import {and,desc,eq,sql} from "drizzle-orm";
import {z} from "zod";
import {db} from "@/database/db";
import {bookings,bookingServiceRequests as requests} from "@/database/schema";
import {seal,unseal} from "../security/session";
import {AppError} from "../errors";
import {allowedStatusChange,eligibleCategories,requestCategories,requestStatuses,type RequestStatus,type ServiceRequestView,type RequestCategory} from "@/shared/booking-center";
import type {ReceiptDetails} from "../email/receipt";

export const createServiceRequestSchema=z.object({id:z.uuid(),bookingId:z.uuid(),category:z.enum(requestCategories),message:z.string().trim().min(10).max(1200)}).strict();
export const updateServiceRequestSchema=z.object({id:z.uuid(),version:z.number().int().min(1),status:z.enum(requestStatuses),message:z.string().trim().min(3).max(1200)}).strict();
type Row=typeof requests.$inferSelect;
type History={status:RequestStatus;message:string;at:string;actor:string};
function requireEmail(emailHash?:string):string{if(!emailHash)throw new AppError("AUTH_REQUIRED",401);return emailHash}
async function ownerBooking(id:string,emailHash?:string){
 const [b]=await db().select().from(bookings).where(and(eq(bookings.id,id),eq(bookings.emailHash,requireEmail(emailHash)))).limit(1);
 if(!b)throw new AppError("NOT_FOUND",404);return b;
}
async function view(r:Row):Promise<ServiceRequestView>{
 const history=await unseal<History[]>(r.encryptedHistory);
 return {id:r.id,bookingId:r.bookingId,category:r.category as RequestCategory,status:r.status as RequestStatus,message:await unseal<string>(r.encryptedMessage),history:history.map(({status,message,at})=>({status,message,at})),createdAt:r.createdAt.toISOString(),updatedAt:r.updatedAt.toISOString(),version:r.version};
}
export async function customerServiceDetails(bookingId:string,emailHash?:string){
 const b=await ownerBooking(bookingId,emailHash);
 const rows=await db().select({request:requests}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(and(eq(requests.bookingId,bookingId),eq(bookings.emailHash,requireEmail(emailHash)))).orderBy(sql`case when ${requests.status}='COMPLETED' then 1 else 0 end`,desc(requests.createdAt)).limit(50);
 const d=b.encryptedDetails?await unseal<ReceiptDetails>(b.encryptedDetails):null;
 const names=(b.kind==="flights"?d?.passengers:d?.guests)??[];
 const travellers=Array.isArray(names)?names.slice(0,30).filter(p=>typeof p?.firstName==="string"&&typeof p?.lastName==="string").map(p=>({firstName:p.firstName.slice(0,120),lastName:p.lastName.slice(0,120)})):[];
 return {requests:await Promise.all(rows.map(r=>view(r.request))),travellers,categories:eligibleCategories(b)};
}
export async function createServiceRequest(input:z.infer<typeof createServiceRequestSchema>,emailHash?:string){
 const b=await ownerBooking(input.bookingId,emailHash);
 // Idempotency: a repeated request UUID for the same booking/category/content is safe.
 const existing=async()=>{
  const [r]=await db().select({request:requests}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(and(eq(requests.id,input.id),eq(requests.bookingId,b.id),eq(bookings.emailHash,requireEmail(emailHash)))).limit(1);
  if(!r)return null;
  const v=await view(r.request);
  if(v.category!==input.category||v.message!==input.message)throw new AppError("VERSION_CONFLICT",409);
  return v;
 };
 const before=await existing();if(before)return before;
 if(!eligibleCategories(b).includes(input.category))throw new AppError("SERVICE_UNAVAILABLE",409);
 // Enforce ownership in the insertion itself. Active-category unique index protects concurrent submissions.
 const message=await seal(input.message),history=await seal([]);
 const inserted=await db().insert(requests).select(db().select({
  id:sql<string>`${input.id}::uuid`.as("id"),bookingId:sql<string>`${bookings.id}`.as("booking_id"),category:sql<string>`${input.category}::text`.as("category"),status:sql<string>`'NEW'::text`.as("status"),encryptedMessage:sql<string>`${message}::text`.as("encrypted_message"),encryptedHistory:sql<string>`${history}::text`.as("encrypted_history"),version:sql<number>`1`.as("version"),createdAt:sql<Date>`now()`.as("created_at"),updatedAt:sql<Date>`now()`.as("updated_at")
 }).from(bookings).where(and(eq(bookings.id,input.bookingId),eq(bookings.emailHash,requireEmail(emailHash))))).onConflictDoNothing().returning();
 if(inserted[0])return view(inserted[0]);
 const repeated=await existing();if(repeated)return repeated;
 throw new AppError("SERVICE_REQUEST_EXISTS",409);
}
export async function adminServiceQueue(page:number,status?:RequestStatus){
 const where=status?eq(requests.status,status):undefined;
 const [{total}]=await db().select({total:sql<number>`count(*)::int`}).from(requests).where(where);
 const rows=await db().select({id:requests.id,bookingId:requests.bookingId,category:requests.category,status:requests.status,updatedAt:requests.updatedAt,reference:bookings.reference,kind:bookings.kind}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(where).orderBy(desc(requests.updatedAt),desc(requests.id)).limit(25).offset((page-1)*25);
 return {rows,total:Number(total),page,pageSize:25};
}
export async function adminServiceDetail(id:string){
 const [r]=await db().select().from(requests).where(eq(requests.id,id)).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);return view(r);
}
export async function updateServiceRequest(input:z.infer<typeof updateServiceRequestSchema>,actor:string){
 const [r]=await db().select().from(requests).where(eq(requests.id,input.id)).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);
 if(r.version!==input.version)throw new AppError("VERSION_CONFLICT",409);
 if(!allowedStatusChange(r.status as RequestStatus,input.status))throw new AppError("INVALID_INPUT",400);
 const history=await unseal<History[]>(r.encryptedHistory);
 if(history.length>=50)throw new AppError("SERVICE_UNAVAILABLE",409);
 const now=new Date();
 const encryptedHistory=await seal([...history,{status:input.status,message:input.message,at:now.toISOString(),actor}]);
 const [updated]=await db().update(requests).set({status:input.status,version:r.version+1,encryptedHistory,updatedAt:now}).where(and(eq(requests.id,r.id),eq(requests.version,r.version),eq(requests.status,r.status))).returning();
 if(!updated)throw new AppError("VERSION_CONFLICT",409);
 return view(updated);
}
