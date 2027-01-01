import {neon} from "@neondatabase/serverless";
import {drizzle} from "drizzle-orm/neon-http";
import {config} from "@/config/env";
import {AppError} from "@/server/errors";
import * as schema from "./schema";
let client:ReturnType<typeof drizzle>|undefined,cachedUrl:string|undefined;
export function db(){
 const url=config().DATABASE_URL;if(!url)throw new AppError("NOT_CONFIGURED",503);
 // Reuse the stateless HTTP client instead of rebuilding it on every query.
 if(!client||cachedUrl!==url){cachedUrl=url;client=drizzle(neon(url),{schema})}
 return client;
}
