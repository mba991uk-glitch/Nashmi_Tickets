import {randomUUID} from "node:crypto";
import {db} from "@/database/db";
import {adminAudit} from "@/database/schema";
export async function audit(actor:string,action:string,target:string,detail:Record<string,unknown>={}){await db().insert(adminAudit).values({id:randomUUID(),actor,action,target,detail})}
