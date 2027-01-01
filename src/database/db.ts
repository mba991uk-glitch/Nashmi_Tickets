import {neon} from "@neondatabase/serverless";
import {drizzle} from "drizzle-orm/neon-http";
import {config} from "@/config/env";
import {AppError} from "@/server/errors";
import * as schema from "./schema";
export function db(){const url=config().DATABASE_URL;if(!url)throw new AppError("NOT_CONFIGURED",503);return drizzle(neon(url),{schema})}
