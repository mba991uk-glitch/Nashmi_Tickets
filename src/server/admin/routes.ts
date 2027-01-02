import {listSupport,supportDetail,supportAttachment,queueReply,replySchema,setSupportStatus,statuses,mailboxes,syncSupportInbox,unreadSupportCount} from "../support/service";
import {financeDashboard,financialEvidenceExport} from "./finance-report";
import {financeEvidence,saveFinanceEvidence} from "./finance-evidence";
import {financeEvidenceSchema,dateWindow} from "./finance-model";
import {providerCommission} from "./provider-commission";
import {operationsCenter} from "./operations-center";
import {adminServiceBoxes,adminServiceQueue,adminServiceDetail,serviceCommand,serviceCommandSchema,unmatchedNuiteeReplies,updateServiceRequest,updateServiceRequestSchema} from "../booking/service-requests";
import {serviceBoxKeys} from "@/shared/service-workflow";
import {z} from "zod";
import {eq} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings} from "@/database/schema";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {adminLogin,adminLogout,requireAdmin,changeOwnerAccess} from "../security/admin";
import {limit} from "../security/rate-limit";
import {permissions,can} from "./roles";
import {getSettings,saveSettings} from "./settings";
import {settingsSchema,type SiteSettings} from "./settings-schema";
import {listQuerySchema,listAdminBookings,overview,bookingDetail,customers,customerDetail,financialReport,listEmail,retryEmail,listAudit} from "./data";
import {staffSchema,listStaff,createStaff,setStaffEnabled} from "./staff";
import {cancel,cancelQuote,reconcile} from "../booking/service";
import {boundedBody} from "../booking/webhook-auth";
import {audit} from "./audit";
const id=z.uuid(),pageSchema=z.coerce.number().int().min(1).max(10000).default(1);
function parse<T>(s:z.ZodType<T>,raw:unknown){const result=s.safeParse(raw);if(!result.success)throw new AppError("INVALID_INPUT");return result.data}
async function body(req:Request){const text=(await boundedBody(req,100000)).toString("utf8");try{return JSON.parse(text)}catch{throw new AppError("INVALID_INPUT")}}
const ok=(payload:unknown)=>Response.json(payload,{headers:{"Cache-Control":"no-store"}});
async function row(id:string){const [b]=await db().select().from(bookings).where(eq(bookings.id,id));if(!b)throw new AppError("NOT_FOUND",404);return b}
export async function adminRoute(req:Request,path:string,owner:string){
 const m=req.method,q=new URL(req.url).searchParams;
 if(path==="admin/login"&&m==="POST"){const b=parse(z.object({access:z.string().min(4).max(200),otp:z.string().regex(/^\d{6}$/),username:z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/).default("owner")}),await body(req));if(b.username!=="owner"){if(b.access.length<20)throw new AppError("INVALID_INPUT");await limit("admin-ip:"+(req.headers.get("cf-connecting-ip")??"local"),8,300);}return ok(await adminLogin(b.access,b.otp,owner,b.username))}
 if(path==="admin/logout"&&m==="POST"){await adminLogout(owner);return ok({ok:true})}
 const actor=await requireAdmin(owner);const need=(p:Parameters<typeof can>[1])=>{if(!can(actor.role,p))throw new AppError("ACCESS_DENIED",403)};
 const page=()=>parse(pageSchema,q.get("page")??undefined),query=()=>parse(listQuerySchema,Object.fromEntries(q));
 if(path==="admin/change-access"&&m==="POST"){
  if(actor.id!=="owner"||actor.role!=="owner")throw new AppError("ACCESS_DENIED",403);
  const key=z.string().min(4).max(200),b=parse(z.object({current:key,next:key,confirmation:key,otp:z.string().regex(/^\d{6}$/)}).strict(),await body(req));
  await changeOwnerAccess(owner,b.current,b.next,b.confirmation,b.otp);return ok({ok:true});
 }
 if(path==="admin/me"&&m==="GET")return ok({...actor,permissions:permissions(actor.role),environment:config().sandbox?"sandbox":"production"});
 if(path==="admin/dashboard"&&m==="GET"){need("overview");const d=await overview();return ok({...d,recent:can(actor.role,"bookings")?d.recent:[]})}
 if(path==="admin/unread-counts"&&m==="GET"){need("operations");await limit("admin-unread:"+actor.id,20,60);const [boxes,supportTickets]=await Promise.all([adminServiceBoxes(),unreadSupportCount()]);return ok({serviceRequests:boxes.reduce((sum,b)=>sum+b.unread,0),supportTickets})}
 if(path==="admin/service-boxes"&&m==="GET"){need("operations");return ok({boxes:await adminServiceBoxes(),unmatched:await unmatchedNuiteeReplies()})}
 if(path==="admin/service-requests"&&m==="GET"){need("operations");return ok(await adminServiceQueue(page(),parse(z.enum(serviceBoxKeys).default("new"),q.get("box")??undefined)))}
 if(path==="admin/service-command"&&m==="POST"){need("operations");await limit("admin-service-command:"+actor.id,20,60);const b=parse(serviceCommandSchema,await body(req));const result=await serviceCommand(b,actor.id);await audit(actor.id,"service.command."+b.action,b.id,{version:result.version,status:result.status});return ok(result)}
 if(path==="admin/service-request"&&m==="GET"){need("operations");const requestId=parse(id,q.get("id"));const result=await adminServiceDetail(requestId);await audit(actor.id,"service.viewed",requestId);return ok(result)}
 if(path==="admin/service-request"&&m==="POST"){need("operations");await limit("admin-service:"+actor.id,20,60);const b=parse(updateServiceRequestSchema,await body(req));const result=await updateServiceRequest(b,actor.id);await audit(actor.id,"service.updated",b.id,{status:b.status,version:result.version});return ok(result)}
 if(path==="admin/bookings"&&m==="GET"){need("bookings");return ok(await listAdminBookings(query()))}
 if(path==="admin/booking"&&m==="GET"){need("bookings");return ok(await bookingDetail(parse(id,q.get("id")),actor))}
 if(path==="admin/customers"&&m==="GET"){need("customers");return ok(await customers(page()))}
 if(path==="admin/customer"&&m==="GET"){need("customers");return ok(await customerDetail(parse(id,q.get("id")),actor))}
 if(path==="admin/payments"&&m==="GET"){need("payments");return ok(await listAdminBookings(query()))}
 if(path==="admin/report"&&m==="GET"){need("finance");return ok(await financialReport(query()))}
 if(path==="admin/finance-dashboard"&&m==="GET"){need("finance");const filters=query(),period=parse(z.enum(["day","month","year"]).default("month"),q.get("period")??undefined);if(filters.from&&filters.to&&!dateWindow(filters.from,filters.to,3660))throw new AppError("INVALID_INPUT");return ok(await financeDashboard(filters,period))}
 if(path==="admin/finance-export"&&m==="GET"){need("finance");const r=await financialEvidenceExport(query());await audit(actor.id,"report.export","finance",{rows:r.rows.length,page:r.page});return ok(r)}
 if(path==="admin/finance-evidence"&&m==="GET"){need("finance");return ok(await financeEvidence(parse(id,q.get("id"))))}
 if(path==="admin/finance-evidence"&&m==="POST"){need("finance");await limit("finance-evidence:"+actor.id,15,60);return ok(await saveFinanceEvidence(actor.id,parse(financeEvidenceSchema,await body(req))))}
 if(path==="admin/commission-report"&&m==="POST"){need("finance");await limit("commission-report:"+actor.id,4,300);const b=parse(z.object({from:z.iso.date(),to:z.iso.date()}),await body(req));const r=await providerCommission(b.from,b.to);await audit(actor.id,"finance.commission_report","provider",{from:b.from,to:b.to,rows:r.rows.length});return ok(r)}
 if(path==="admin/operations-center"&&m==="GET"){need("operations");return ok(await operationsCenter())}

 if(path==="admin/export"&&m==="GET"){need("finance");const r=await listAdminBookings(query(),1000);await audit(actor.id,"report.export","bookings",{rows:r.rows.length,page:r.page});return ok(r)}
 if(path==="admin/settings"&&m==="GET"){if(!can(actor.role,"settings")&&!can(actor.role,"content"))throw new AppError("ACCESS_DENIED",403);return ok(await getSettings())}
 if(path==="admin/settings"&&m==="POST"){
  const b=parse(z.object({version:z.number().int().min(0),value:settingsSchema,section:z.enum(["business","services","currencies","content"])}),await body(req));
  const groups:Record<typeof b.section,(keyof SiteSettings)[]>={business:["company","supportEmail","phone","address"],services:["markup","serviceMarkups","flights","hotels","adventures"],currencies:["currencies","defaultCurrency","defaultLanguage"],content:["pages","destinations"]};
  need(b.section==="content"?"content":"settings");await limit("admin-settings:"+actor.id,15,60);return ok(await saveSettings(actor.id,b.version,b.value,groups[b.section]));
 }
 if(path==="admin/staff"&&m==="GET"){need("staff");return ok({rows:await listStaff()})}
 if(path==="admin/staff"&&m==="POST"){need("staff");await limit("admin-staff:"+actor.id,5,300);return ok(await createStaff(actor.id,parse(staffSchema,await body(req))))}
 if(path==="admin/staff-enabled"&&m==="POST"){need("staff");const b=parse(z.object({id,enabled:z.boolean()}),await body(req));return ok(await setStaffEnabled(actor.id,b.id,b.enabled))}
 if(path==="admin/audit"&&m==="GET"){need("audit");return ok(await listAudit(page()))}
 if(path==="admin/support-tickets"&&m==="GET"){need("operations");return ok(await listSupport(page(),parse(z.enum(statuses).optional(),q.get("status")??undefined),parse(z.enum(mailboxes).optional(),q.get("mailbox")??undefined)))}
 if(path==="admin/support-ticket"&&m==="GET"){need("operations");const ticketId=parse(id,q.get("id"));const result=await supportDetail(ticketId,page());await audit(actor.id,"support.viewed",ticketId);return ok(result)}
 if(path==="admin/support-attachment"&&m==="GET"){need("operations");await limit("support-download:"+actor.id,40,60);const ticketId=parse(id,q.get("ticketId")),messageId=parse(id,q.get("messageId")),index=q.has("index")?parse(z.coerce.number().int().min(0).max(10000),q.get("index")):null;await audit(actor.id,"support.attachment",ticketId);return supportAttachment(ticketId,messageId,index)}
 if(path==="admin/support-reply"&&m==="POST"){need("operations");await limit("support-reply:"+actor.id,15,60);const b=parse(replySchema,await body(req));const result=await queueReply(b);await audit(actor.id,"support.reply",b.ticketId,{messageId:result.id,status:result.status});return ok(result)}
 if(path==="admin/support-status"&&m==="POST"){need("operations");const b=parse(z.object({id,status:z.enum(statuses)}).strict(),await body(req));await limit("support-status:"+actor.id,30,60);const result=await setSupportStatus(b.id,b.status);await audit(actor.id,"support.status",b.id,{status:b.status});return ok(result)}
 if(path==="admin/support-sync"&&m==="POST"){need("operations");await limit("support-sync:"+actor.id,2,60);return ok({imported:await syncSupportInbox()})}
 if(path==="admin/email"&&m==="GET"){need("email");return ok(await listEmail(page()))}
 if(path==="admin/email-retry"&&m==="POST"){need("email");const b=parse(z.object({bookingId:id}),await body(req));await limit("admin-email:"+actor.id,5,60);return ok(await retryEmail(actor.id,b.bookingId))}
 if(path==="admin/reconcile"&&m==="POST"){need("operations");const b=parse(z.object({bookingId:id}),await body(req));await limit("admin-reconcile:"+actor.id,8,60);await audit(actor.id,"booking.reconcile",b.bookingId);return ok(await reconcile(await row(b.bookingId)))}
 if(path==="admin/cancel-quote"&&m==="POST"){need("operations");const b=parse(z.object({bookingId:id}),await body(req));await limit("admin-cancel:"+actor.id,8,60);const r=await row(b.bookingId);await audit(actor.id,"booking.cancel_quote",b.bookingId);return ok(await cancelQuote(r.id,r.owner,undefined,true))}
 if(path==="admin/cancel"&&m==="POST"){need("operations");const b=parse(z.object({bookingId:id,token:id,confirm:z.literal(true)}),await body(req));await limit("admin-cancel:"+actor.id,8,60);const r=await row(b.bookingId);await audit(actor.id,"booking.cancel_requested",b.bookingId);return ok(await cancel(r.id,b.token,r.owner,undefined,true))}
 throw new AppError("NOT_FOUND",404);
}
