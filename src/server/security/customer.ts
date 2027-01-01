import {timingSafeEqual} from "node:crypto";
import {limit} from "./rate-limit";
import {and,eq,lt,gt,sql} from "drizzle-orm";
import {db} from "@/database/db";
import {otpChallenges} from "@/database/schema";
import {hash,createOtp} from "./session";
import {setCustomerSession} from "./accounts";
import {sendEmail} from "../email/send";
import {AppError} from "../errors";
export async function requestCode(email:string,language:string){
 const emailHash=hash("email:"+email.trim().toLowerCase());await limit("otp-email:"+emailHash,5,3600);const code=createOtp(),expiresAt=new Date(Date.now()+10*60000),codeHash=hash("otp:"+emailHash+":"+code);
 const [row]=await db().insert(otpChallenges).values({emailHash,codeHash,expiresAt}).onConflictDoUpdate({target:otpChallenges.emailHash,set:{codeHash,expiresAt,attempts:0,sentAt:new Date()},where:lt(otpChallenges.sentAt,new Date(Date.now()-60000))}).returning();
 if(!row)throw new AppError("RATE_LIMIT",429);
 await sendEmail(email,language==="ar"?"رمز الدخول إلى Nashmi Tickets":"Nashmi Tickets sign-in code",code,"otp/"+emailHash+"/"+Date.now())
}
export async function verifyCode(email:string,code:string){
 const emailHash=hash("email:"+email.trim().toLowerCase());await limit("otp-verify-email:"+emailHash,10,3600);
 const [row]=await db().update(otpChallenges).set({attempts:sql`${otpChallenges.attempts}+1`}).where(and(eq(otpChallenges.emailHash,emailHash),lt(otpChallenges.attempts,5),gt(otpChallenges.expiresAt,new Date()))).returning();
 if(!row||!timingSafeEqual(Buffer.from(row.codeHash,"hex"),Buffer.from(hash("otp:"+emailHash+":"+code),"hex")))throw new AppError("INVALID_CODE",403);
 const [used]=await db().delete(otpChallenges).where(and(eq(otpChallenges.emailHash,emailHash),eq(otpChallenges.codeHash,row.codeHash),gt(otpChallenges.expiresAt,new Date()))).returning();
 if(!used)throw new AppError("INVALID_CODE",403);
 await setCustomerSession(emailHash)
}
