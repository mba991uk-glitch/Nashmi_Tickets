import {createHash,randomUUID,timingSafeEqual} from "node:crypto";
import {eq,sql} from "drizzle-orm";
import {config} from "@/config/env";
import {db} from "@/database/db";
import {adminOwnerAccess} from "@/database/schema";
import {AppError} from "../errors";
import {hash} from "./session";
import {makeAdminAccessHash,verifyPassword} from "./password";

const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
export function equalAccess(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}

// A fresh Cloudflare ADMIN_ACCESS_HASH is the out-of-band recovery mechanism.
// A stored rotation is authoritative only for the bootstrap secret it replaced.
// Never fall back on a failed DB query or invalid stored hash.
export async function ownerAccess(){
 const c=config();if(!c.ADMIN_ACCESS_HASH||!c.ADMIN_TOTP_SECRET)throw new AppError("ADMIN_UNAVAILABLE",503);
 const bootstrap=c.ADMIN_ACCESS_HASH.toLowerCase(),fingerprint=sha("owner-bootstrap:"+bootstrap);
 const [row]=await db().select().from(adminOwnerAccess).where(eq(adminOwnerAccess.id,"owner"));
 const active=!!row&&row.bootstrapFingerprint===fingerprint;
 const revision=row?.revision??null;
 return {bootstrap,fingerprint,revision,active,credential:active?row!.accessHash:bootstrap,secret:c.ADMIN_TOTP_SECRET,
  sessionHash:hash(JSON.stringify(["admin-owner-v2",fingerprint,revision,active,c.ADMIN_TOTP_SECRET]))};
}
export type OwnerAccess=Awaited<ReturnType<typeof ownerAccess>>;
export async function matchesOwnerAccess(state:OwnerAccess,access:string){
 return state.active?verifyPassword(access,state.credential):equalAccess(sha(access),state.bootstrap);
}

// The current revision is compared in the write itself, even for first use or
// recovery. The audit event is committed atomically, and contains no credentials.
export async function persistOwnerAccess(state:OwnerAccess,next:string){
 if(equalAccess(sha(next),state.bootstrap)||await matchesOwnerAccess(state,next))throw new AppError("ADMIN_ACCESS_REUSED");
 const digest=await makeAdminAccessHash(next),revision=randomUUID(),auditId=randomUUID();
 const r=await db().execute(sql`WITH saved AS (
  INSERT INTO admin_owner_access(id,bootstrap_fingerprint,access_hash,revision)
  SELECT 'owner',${state.fingerprint},${digest},${revision}::uuid WHERE ${state.revision}::uuid IS NULL
  ON CONFLICT(id) DO NOTHING RETURNING revision
 ), updated AS (
  UPDATE admin_owner_access SET bootstrap_fingerprint=${state.fingerprint},access_hash=${digest},revision=${revision}::uuid,updated_at=now()
  WHERE id='owner' AND revision=${state.revision}::uuid RETURNING revision
 ), changed AS (SELECT revision FROM saved UNION ALL SELECT revision FROM updated)
 INSERT INTO admin_audit(id,actor,action,target,detail)
 SELECT ${auditId}::uuid,'owner','auth.access_rotated','owner','{}'::jsonb FROM changed RETURNING id`);
 if(!r.rows.length)throw new AppError("VERSION_CONFLICT",409);
}
