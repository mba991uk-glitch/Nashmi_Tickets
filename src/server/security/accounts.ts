import {randomBytes,randomInt,randomUUID} from "node:crypto";
import {cookies} from "next/headers";
import {and,eq,gt,lt,sql} from "drizzle-orm";
import {db} from "@/database/db";
import {customerAccounts as accounts,customerAuthSessions as sessions,customerSignupChallenges as challenges,customerAuthEvents as events,bookings} from "@/database/schema";
import {hash,seal,unseal,equalSecret,customerCookieOptions,rotateCustomerOwner} from "./session";
import {makePasswordHash,verifyPassword,validatePassword} from "./password";
import {sendEmail} from "../email/send";
import {AppError} from "../errors";
import {limit} from "./rate-limit";
import {config} from "@/config/env";
type Language="ar"|"en";
type Account=typeof accounts.$inferSelect;
export type CustomerIdentity={emailHash:string;accountId:string|null;mode:"account"|"otp";email?:string};
const cookie="nt_customer_v2",tokenHash=(t:string)=>hash("customer-session:"+t),emailHash=(e:string)=>hash("email:"+e.trim().toLowerCase()),resetHash=(t:string)=>hash("customer-reset:"+t),signupHash=(t:string)=>hash("customer-signup:"+t),emailChangeHash=(t:string)=>hash("customer-email-change:"+t),emailChangeCodeHash=(id:string,c:string)=>hash("customer-email-change-code:"+id+":"+c);
const tokenPattern=/^[a-f0-9]{64}$/;
async function audit(event:string,emailHash?:string){try{await db().insert(events).values({id:randomUUID(),emailHash,event})}catch{/* logging must not expose credentials or fail an authenticated response */}}
async function findAccount(h:string){return (await db().select().from(accounts).where(eq(accounts.emailHash,h)).limit(1))[0]}
async function removeSession(){const jar=await cookies(),raw=jar.get(cookie)?.value;if(raw&&tokenPattern.test(raw))await db().delete(sessions).where(eq(sessions.tokenHash,tokenHash(raw)));jar.set(cookie,"",{...customerCookieOptions(),maxAge:0})}
export async function setCustomerSession(h:string,account?:Account){
 // Revoke the prior browser identity and rotate its guest cookie, preventing shared-browser cross-account history.
 await removeSession();const owner=await rotateCustomerOwner(),raw=randomBytes(32).toString("hex"),ttl=86400;
 await db().insert(sessions).values({tokenHash:tokenHash(raw),emailHash:h,accountId:account?.id,authVersion:account?.authVersion,ownerHash:owner,expiresAt:new Date(Date.now()+ttl*1000)});
 (await cookies()).set(cookie,raw,{...customerCookieOptions(),maxAge:ttl});
}
export async function customerIdentity(owner:string):Promise<CustomerIdentity|null>{
 const raw=(await cookies()).get(cookie)?.value;if(!raw||!tokenPattern.test(raw))return null;
 const [s]=await db().select().from(sessions).where(and(eq(sessions.tokenHash,tokenHash(raw)),eq(sessions.ownerHash,owner),gt(sessions.expiresAt,new Date()))).limit(1);
 if(!s)return null;if(!s.accountId)return {emailHash:s.emailHash,accountId:null,mode:"otp"};
 const a=await findAccount(s.emailHash);if(!a||a.id!==s.accountId||a.authVersion!==s.authVersion)return null;
 return {emailHash:s.emailHash,accountId:a.id,mode:"account",email:await unseal<string>(a.encryptedEmail)};
}
export async function logoutCustomer(){await removeSession();await rotateCustomerOwner()}
export async function signupStart(email:string,password:string,lang:Language){
 validatePassword(password);const h=emailHash(email);await limit("signup-email:"+h,4,3600);
 if(await findAccount(h))return;
 const [pending]=await db().select().from(challenges).where(eq(challenges.emailHash,h)).limit(1);
 const keep=pending&&pending.expiresAt>new Date()&&pending.encryptedEmail?pending:null;
 const encryptedEmail=keep?keep.encryptedEmail!:await seal(email.trim().toLowerCase());
 // Always hash the password submitted now. Reusing a pending hash let anyone who
 // pre-registered the address pick the password of the account the owner finally confirms.
 const passwordHash=await makePasswordHash(password);
 const token=randomBytes(32).toString("hex"),digest=signupHash(token),expiresAt=new Date(Date.now()+600000);
 const [row]=await db().insert(challenges).values({emailHash:h,encryptedEmail,passwordHash,tokenHash:digest,expiresAt}).onConflictDoUpdate({target:challenges.emailHash,set:{encryptedEmail,passwordHash,tokenHash:digest,codeHash:null,attempts:0,expiresAt,sentAt:new Date()},where:lt(challenges.sentAt,new Date(Date.now()-60000))}).returning();
 if(!row)return;
 // Only the writer that stored this token may mail it. The link and the password hash the
 // account will be created from are written by the same statement, so they cannot diverge.
 if(row.tokenHash!==digest)return;
 const url=new URL("/login",config().APP_URL);url.hash="confirm="+token;
 try{await sendEmail(email,lang==="ar"?"تأكيد إنشاء حساب Nashmi Tickets":"Confirm your Nashmi Tickets account",lang==="ar"?"رابط تأكيد التسجيل صالح لمدة 10 دقائق ويستخدم مرة واحدة:\n"+url.href:"This single-use registration confirmation link expires in 10 minutes:\n"+url.href,"signup/"+h+"/"+Date.now())}catch{await audit("signup_email_failed",h)}
}
export async function signupConfirm(token:string){
 if(!tokenPattern.test(token))throw new AppError("INVALID_SIGNUP_LINK",403);
 const digest=signupHash(token);
 const [used]=await db().delete(challenges).where(and(eq(challenges.tokenHash,digest),gt(challenges.expiresAt,new Date()))).returning();
 if(!used||!used.encryptedEmail||!used.passwordHash)throw new AppError("INVALID_SIGNUP_LINK",403);
 const [a]=await db().insert(accounts).values({id:randomUUID(),emailHash:used.emailHash,encryptedEmail:used.encryptedEmail,passwordHash:used.passwordHash}).onConflictDoNothing().returning();
 if(!a)throw new AppError("ACCOUNT_EXISTS",409);await audit("signup",used.emailHash);await setCustomerSession(used.emailHash,a)
}
export async function loginCustomer(email:string,password:string){
 const h=emailHash(email);await limit("login-email:"+h,8,900);const a=await findAccount(h);
 if(!await verifyPassword(password,a?.passwordHash)||!a){await audit("login_failed",h);throw new AppError("INVALID_CREDENTIALS",401)}
 await setCustomerSession(h,a);await audit("login",h);
}
export async function resetStart(email:string,lang:Language){
 const h=emailHash(email);await limit("reset-email:"+h,4,3600);
 const a=await findAccount(h);if(!a)return;
 const token=randomBytes(32).toString("hex"),expires=new Date(Date.now()+15*60000);
 await db().update(accounts).set({resetTokenHash:resetHash(token),resetExpiresAt:expires}).where(eq(accounts.id,a.id));
 const url=new URL("/login",config().APP_URL);url.hash="reset="+token;
 // Fragment keeps the secret out of server URLs, logs and referrers. Generic outward response.
 try{await sendEmail(email,lang==="ar"?"استعادة كلمة مرور Nashmi Tickets":"Reset your Nashmi Tickets password",lang==="ar"?"رابط صالح لمدة 15 دقيقة ويستخدم مرة واحدة:\n"+url.href:"This single-use link expires in 15 minutes:\n"+url.href,"reset/"+h+"/"+Date.now())}catch{await audit("reset_email_failed",h)}
}
export async function resetFinish(token:string,password:string){
 validatePassword(password);if(!tokenPattern.test(token))throw new AppError("INVALID_RESET",403);
 const digest=resetHash(token),[found]=await db().select({id:accounts.id}).from(accounts).where(and(eq(accounts.resetTokenHash,digest),gt(accounts.resetExpiresAt,new Date()))).limit(1);
 if(!found)throw new AppError("INVALID_RESET",403);
 const passwordHash=await makePasswordHash(password);
 const [a]=await db().update(accounts).set({passwordHash,authVersion:sql`${accounts.authVersion}+1`,resetTokenHash:null,resetExpiresAt:null,updatedAt:new Date()}).where(and(eq(accounts.id,found.id),eq(accounts.resetTokenHash,digest),gt(accounts.resetExpiresAt,new Date()))).returning();
 if(!a)throw new AppError("INVALID_RESET",403);await db().delete(sessions).where(eq(sessions.emailHash,a.emailHash));await audit("password_reset",a.emailHash);await logoutCustomer();
}
export async function changePassword(identity:CustomerIdentity,current:string,password:string){
 if(identity.mode!=="account")throw new AppError("AUTH_REQUIRED",401);
 validatePassword(password);await limit("password-change:"+identity.emailHash,5,900);const a=await findAccount(identity.emailHash);
 if(!a||!await verifyPassword(current,a.passwordHash))throw new AppError("INVALID_CREDENTIALS",401);
 const [changed]=await db().update(accounts).set({passwordHash:await makePasswordHash(password),authVersion:sql`${accounts.authVersion}+1`,resetTokenHash:null,resetExpiresAt:null,updatedAt:new Date()}).where(and(eq(accounts.id,a.id),eq(accounts.authVersion,a.authVersion))).returning();
 if(!changed)throw new AppError("INVALID_CREDENTIALS",401);
 await db().delete(sessions).where(eq(sessions.emailHash,a.emailHash));await audit("password_changed",a.emailHash);await logoutCustomer()
}

export type CustomerProfile={firstName?:string;lastName?:string;birthday?:string;phone?:string;gender?:"M"|"F";passportNumber?:string;passportExpiry?:string;nationality?:string;passportIssueCountry?:string};
async function ownAccount(identity:CustomerIdentity){if(identity.mode!=="account"||!identity.accountId)throw new AppError("AUTH_REQUIRED",401);const a=await findAccount(identity.emailHash);if(!a||a.id!==identity.accountId)throw new AppError("AUTH_REQUIRED",401);return a}
export async function getCustomerProfile(identity:CustomerIdentity):Promise<CustomerProfile>{const a=await ownAccount(identity);if(!a.encryptedProfile)return {};try{return await unseal<CustomerProfile>(a.encryptedProfile)}catch{return {}}}
export async function saveCustomerProfile(identity:CustomerIdentity,profile:CustomerProfile){const a=await ownAccount(identity);const clean=Object.fromEntries(Object.entries(profile).filter(([,v])=>typeof v==="string"&&v.trim()!=="").map(([k,v])=>[k,(v as string).trim()]));await db().update(accounts).set({encryptedProfile:Object.keys(clean).length?await seal(clean):null,updatedAt:new Date()}).where(eq(accounts.id,a.id));await audit("profile_saved",a.emailHash)}
export async function emailChangeStart(identity:CustomerIdentity,newEmail:string,lang:Language){
 const a=await ownAccount(identity),email=newEmail.trim().toLowerCase(),h=emailHash(email);
 if(h===a.emailHash)throw new AppError("INVALID_INPUT");await limit("email-change:"+a.id,4,3600);
 if(await findAccount(h))throw new AppError("EMAIL_TAKEN",409);
 const code=String(randomInt(0,1000000)).padStart(6,"0");
 await db().update(accounts).set({pendingEmailEncrypted:await seal(email),emailChangeCodeHash:emailChangeCodeHash(a.id,code),emailChangeTokenHash:null,emailChangeExpiresAt:new Date(Date.now()+600000),updatedAt:new Date()}).where(eq(accounts.id,a.id));
 const old=await unseal<string>(a.encryptedEmail);
 try{await sendEmail(old,lang==="ar"?"رمز تغيير بريد Nashmi Tickets":"Your Nashmi Tickets email change code",lang==="ar"?"رمز تغيير بريدك صالح لمدة 10 دقائق:\n"+code+"\nإذا لم تطلب تغيير البريد فتجاهل هذه الرسالة.":"Your email change code expires in 10 minutes:\n"+code+"\nIf you did not request this, ignore this email.","email-change-code/"+a.id+"/"+Date.now())}catch{await audit("email_change_code_failed",a.emailHash);throw new AppError("EMAIL_UNAVAILABLE",503)}
}
export async function emailChangeVerify(identity:CustomerIdentity,code:string,lang:Language){
 const a=await ownAccount(identity);await limit("email-change-verify:"+a.id,10,600);
 if(!a.pendingEmailEncrypted||!a.emailChangeCodeHash||!a.emailChangeExpiresAt||a.emailChangeExpiresAt<=new Date()||!equalSecret(a.emailChangeCodeHash,emailChangeCodeHash(a.id,code)))throw new AppError("INVALID_CODE",403);
 const email=await unseal<string>(a.pendingEmailEncrypted);
 if(await findAccount(emailHash(email)))throw new AppError("EMAIL_TAKEN",409);
 const token=randomBytes(32).toString("hex");
 await db().update(accounts).set({emailChangeCodeHash:null,emailChangeTokenHash:emailChangeHash(token),emailChangeExpiresAt:new Date(Date.now()+600000),updatedAt:new Date()}).where(eq(accounts.id,a.id));
 const url=new URL("/login",config().APP_URL);url.hash="email-confirm="+token;
 try{await sendEmail(email,lang==="ar"?"تأكيد بريدك الجديد في Nashmi Tickets":"Confirm your new Nashmi Tickets email",lang==="ar"?"رابط تأكيد بريدك الجديد صالح لمدة 10 دقائق ويستخدم مرة واحدة:\n"+url.href:"This single-use link to confirm your new email expires in 10 minutes:\n"+url.href,"email-change-link/"+a.id+"/"+Date.now())}catch{await audit("email_change_link_failed",a.emailHash);throw new AppError("EMAIL_UNAVAILABLE",503)}
}
export async function emailChangeConfirm(token:string){
 if(!tokenPattern.test(token))throw new AppError("INVALID_EMAIL_CHANGE",403);
 const digest=emailChangeHash(token),[found]=await db().select().from(accounts).where(and(eq(accounts.emailChangeTokenHash,digest),gt(accounts.emailChangeExpiresAt,new Date()))).limit(1);
 if(!found||!found.pendingEmailEncrypted)throw new AppError("INVALID_EMAIL_CHANGE",403);
 const email=await unseal<string>(found.pendingEmailEncrypted),h=emailHash(email),existing=await findAccount(h);
 if(existing&&existing.id!==found.id)throw new AppError("EMAIL_TAKEN",409);
 const changed=await db().transaction(async tx=>{
  const [a]=await tx.update(accounts).set({emailHash:h,encryptedEmail:found.pendingEmailEncrypted!,authVersion:sql`${accounts.authVersion}+1`,pendingEmailEncrypted:null,emailChangeCodeHash:null,emailChangeTokenHash:null,emailChangeExpiresAt:null,resetTokenHash:null,resetExpiresAt:null,updatedAt:new Date()}).where(and(eq(accounts.id,found.id),eq(accounts.emailChangeTokenHash,digest),gt(accounts.emailChangeExpiresAt,new Date()))).returning();
  if(!a)return null;
  // Carry private list preferences along with the bookings after verified email change.
  await tx.execute(sql`INSERT INTO customer_hidden_bookings (booking_id,email_hash,hidden_at)
   SELECT b.id,${h},v.hidden_at FROM bookings b JOIN customer_hidden_bookings v ON v.booking_id=b.id AND v.email_hash=b.email_hash
   WHERE b.email_hash=${found.emailHash} ON CONFLICT DO NOTHING`);
  await tx.update(bookings).set({emailHash:h}).where(eq(bookings.emailHash,found.emailHash));
  await tx.delete(sessions).where(eq(sessions.emailHash,found.emailHash));
  return a;
 });
 if(!changed)throw new AppError("INVALID_EMAIL_CHANGE",403);
 await audit("email_changed",h);await setCustomerSession(h,changed);
}
