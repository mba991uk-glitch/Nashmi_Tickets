import {cookies} from "next/headers";
import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {sign,unsign,hash,unseal} from "./session";
import {limit} from "./rate-limit";
import {db} from "@/database/db";
import {adminStaff} from "@/database/schema";
import {eq} from "drizzle-orm";
import {can,permissions,type AdminRole,type AdminPermission} from "../admin/roles";
import {audit} from "../admin/audit";
import {ownerAccess,matchesOwnerAccess,persistOwnerAccess} from "./admin-owner-access";
import {validateAdminAccess} from "./password";
function bytes(base32:string){let bits=0,value=0;const out:number[]=[];for(const c of base32){const index="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);if(index<0)throw new Error("INVALID_SECRET");value=(value<<5)|index;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}}return Buffer.from(out)}
export function totp(secret:string,step:number){
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));const digest=createHmac("sha1",bytes(secret)).update(counter).digest();const offset=digest[digest.length-1]&15;return ((digest.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,"0")
}
function eqSafe(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
export type AdminPrincipal={id:string;name:string;role:AdminRole};
export async function adminLogin(access:string,otp:string,owner:string,username="owner"){
 const c=config();let id="owner",role:AdminRole="owner",name="Owner",credential=c.ADMIN_ACCESS_HASH,secret=c.ADMIN_TOTP_SECRET,version=0;
 const ownerState=username==="owner"?await ownerAccess():null;
 if(ownerState){credential=ownerState.credential;secret=ownerState.secret}
 if(username!=="owner"){
  const [staff]=await db().select().from(adminStaff).where(eq(adminStaff.username,username));
  if(!staff?.enabled)throw new AppError("ACCESS_DENIED",403);
  id=staff.id;name=staff.displayName;role=staff.role as AdminRole;credential=staff.accessHash;secret=await unseal<string>(staff.encryptedTotp);version=staff.version;
 }
 if(!credential||!secret)throw new AppError("ADMIN_UNAVAILABLE",503);
 if(!ownerState)await limit("admin-auth:"+owner,5,300);
 const actual=createHash("sha256").update(access).digest("hex");
 const step=Math.floor(Date.now()/30000);const matched=[step-1,step,step+1].find(s=>eqSafe(totp(secret!,s),otp));
 if(matched===undefined||!(ownerState?await matchesOwnerAccess(ownerState,access):eqSafe(actual,credential.toLowerCase())))throw new AppError("ACCESS_DENIED",403);
 try{await limit("admin-totp:"+id+":"+matched,1,100)}catch(e){if(ownerState&&e instanceof AppError&&e.code==="RATE_LIMIT")throw new AppError("INVALID_CODE",403);throw e}
 await audit(id,"auth.login",id);
 const payload=JSON.stringify({owner,id,version,expires:Date.now()+30*60000,configHash:ownerState?.sessionHash??hash(credential+":"+secret)});
 (await cookies()).set("nt_admin",sign(payload),{httpOnly:true,secure:c.APP_URL.startsWith("https://"),sameSite:"strict",path:"/",maxAge:1800});
 return {id,name,role,permissions:permissions(role)}
}
export async function adminPrincipal(owner:string):Promise<AdminPrincipal|null>{
 const c=config();try{const p=JSON.parse(unsign((await cookies()).get("nt_admin")?.value)??"null");if(!p||p.owner!==owner||p.expires<=Date.now())return null;
 if(!p.id||p.id==="owner"){if(!c.ADMIN_ACCESS_HASH||!c.ADMIN_TOTP_SECRET||p.configHash!==(await ownerAccess()).sessionHash)return null;return {id:"owner",name:"Owner",role:"owner"}}
 const [s]=await db().select({id:adminStaff.id,displayName:adminStaff.displayName,role:adminStaff.role,enabled:adminStaff.enabled,version:adminStaff.version}).from(adminStaff).where(eq(adminStaff.id,p.id));
 if(!s?.enabled||s.version!==p.version)return null;return {id:s.id,name:s.displayName,role:s.role as AdminRole}
 }catch{return null}
}
export async function requireAdmin(owner:string,p?:AdminPermission){const actor=await adminPrincipal(owner);if(!actor||p&&!can(actor.role,p))throw new AppError("ACCESS_DENIED",403);return actor}
export async function adminAuthorized(owner:string){return !!await adminPrincipal(owner)}
export async function adminLogout(owner:string){const a=await adminPrincipal(owner);if(a)await audit(a.id,"auth.logout",a.id);(await cookies()).delete("nt_admin")}

// Rotation requires a live owner session and fresh MFA, not just possession of a session cookie.
export async function changeOwnerAccess(owner:string,current:string,next:string,confirmation:string,otp:string){
 const actor=await requireAdmin(owner,"staff");if(actor.id!=="owner"||actor.role!=="owner")throw new AppError("ACCESS_DENIED",403);
 if(current.length<4||current.length>200||next.length<4||next.length>200||!/^\d{6}$/.test(otp))throw new AppError("INVALID_INPUT");
 if(next!==confirmation)throw new AppError("PASSWORD_MISMATCH");
 validateAdminAccess(next);
 await limit("admin-access-rotation:owner",5,300);
 const state=await ownerAccess(),jar=await cookies();
 const session=JSON.parse(unsign(jar.get("nt_admin")?.value)??"null");
 if(!session||session.configHash!==state.sessionHash||session.expires<=Date.now())throw new AppError("ACCESS_DENIED",403);
 const step=Math.floor(Date.now()/30000),matched=[step-1,step,step+1].find(s=>eqSafe(totp(state.secret,s),otp));
 if(matched===undefined||!await matchesOwnerAccess(state,current))throw new AppError("ADMIN_ACCESS_VERIFICATION_FAILED",403);
 await limit("admin-totp:owner:"+matched,1,100);
 await persistOwnerAccess(state,next);
 jar.delete("nt_admin");
}
