import {randomUUID,randomBytes,createHash} from "node:crypto";
import {db} from "@/database/db";
import {adminStaff,adminAudit} from "@/database/schema";
import {eq,sql,desc} from "drizzle-orm";
import {seal} from "../security/session";
import {AppError} from "../errors";
import {z} from "zod";
export const staffSchema=z.object({username:z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/).refine(v=>v!=="owner"),displayName:z.string().trim().min(2).max(80),role:z.enum(["operations","finance","content","viewer"])});
const publicFields={id:adminStaff.id,username:adminStaff.username,displayName:adminStaff.displayName,role:adminStaff.role,enabled:adminStaff.enabled,createdAt:adminStaff.createdAt};
export function listStaff(){return db().select(publicFields).from(adminStaff).orderBy(desc(adminStaff.createdAt)).limit(200)}
function base32(b:Buffer){const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let n=0,v=0,s="";for(const x of b){v=(v<<8)|x;n+=8;while(n>=5){s+=alphabet[(v>>>(n-5))&31];n-=5}}if(n)s+=alphabet[(v<<(5-n))&31];return s}
export async function createStaff(actor:string,input:z.infer<typeof staffSchema>){
 const id=randomUUID(),access=randomBytes(27).toString("base64url"),totpSecret=base32(randomBytes(20)),accessHash=createHash("sha256").update(access).digest("hex"),encryptedTotp=await seal(totpSecret);
 const r=await db().execute(sql`WITH created AS (INSERT INTO admin_staff(id,username,display_name,role,access_hash,encrypted_totp) VALUES(${id}::uuid,${input.username},${input.displayName},${input.role},${accessHash},${encryptedTotp}) ON CONFLICT(username) DO NOTHING RETURNING id)
 INSERT INTO admin_audit(id,actor,action,target,detail) SELECT ${randomUUID()}::uuid,${actor},'staff.created',id::text,${JSON.stringify({role:input.role})}::jsonb FROM created RETURNING id`);
 if(!r.rows.length)throw new AppError("ADMIN_EXISTS",409);return {id,username:input.username,access,totpSecret};
}
export async function setStaffEnabled(actor:string,id:string,enabled:boolean){
 const r=await db().execute(sql`WITH changed AS (UPDATE admin_staff SET enabled=${enabled},version=version+1 WHERE id=${id}::uuid RETURNING id)
 INSERT INTO admin_audit(id,actor,action,target,detail) SELECT ${randomUUID()}::uuid,${actor},${enabled?"staff.enabled":"staff.disabled"},id::text,'{}'::jsonb FROM changed RETURNING id`);
 if(!r.rows.length)throw new AppError("NOT_FOUND",404);return {ok:true};
}
