import {sql} from "drizzle-orm";
import {db} from "@/database/db";
import {rateLimits} from "@/database/schema";
import {AppError} from "../errors";
import {hash} from "./session";
export async function limit(key:string,max:number,seconds:number){
 const expires=new Date(Date.now()+seconds*1000);
 const [row]=await db().insert(rateLimits).values({key:hash("limit:"+key),count:1,expiresAt:expires}).onConflictDoUpdate({target:rateLimits.key,set:{count:sql`CASE WHEN ${rateLimits.expiresAt} <= now() THEN 1 ELSE ${rateLimits.count}+1 END`,expiresAt:sql`CASE WHEN ${rateLimits.expiresAt} <= now() THEN ${expires} ELSE ${rateLimits.expiresAt} END`}}).returning({count:rateLimits.count});
 if(row.count>max)throw new AppError("RATE_LIMIT",429)
}
