import {sql} from "drizzle-orm";
import {db} from "@/database/db";

// Unauthenticated traffic creates bookkeeping rows by design (rate limits, one-time
// codes, pre-auth sessions). They are only meaningful until they expire, so the
// scheduler removes them instead of letting the tables grow without bound.
// Every statement deletes at most 5,000 rows, rechecking expiry in case a row was renewed.
const passes=[
 ["rate_limits",sql`DELETE FROM rate_limits WHERE expires_at < now() - interval '1 day' AND key IN (SELECT key FROM rate_limits WHERE expires_at < now() - interval '1 day' ORDER BY key LIMIT 5000)`],
 ["otp_challenges",sql`DELETE FROM otp_challenges WHERE expires_at < now() - interval '1 day' AND email_hash IN (SELECT email_hash FROM otp_challenges WHERE expires_at < now() - interval '1 day' ORDER BY email_hash LIMIT 5000)`],
 ["customer_signup_challenges",sql`DELETE FROM customer_signup_challenges WHERE expires_at < now() - interval '1 day' AND email_hash IN (SELECT email_hash FROM customer_signup_challenges WHERE expires_at < now() - interval '1 day' ORDER BY email_hash LIMIT 5000)`],
 ["customer_auth_sessions",sql`DELETE FROM customer_auth_sessions WHERE expires_at < now() AND token_hash IN (SELECT token_hash FROM customer_auth_sessions WHERE expires_at < now() ORDER BY token_hash LIMIT 5000)`],
 // Replay protection only has to outlive the accepted signature age (at most one day).
 ["provider_webhook_events",sql`DELETE FROM provider_webhook_events WHERE created_at < now() - interval '30 days' AND id IN (SELECT id FROM provider_webhook_events WHERE created_at < now() - interval '30 days' ORDER BY id LIMIT 5000)`]
] as const;

export async function pruneExpiredRecords(){
 const results=await Promise.allSettled(passes.map(([,statement])=>db().execute(statement)));
 results.forEach((result,index)=>{
  // Never log row contents or connection details, only the failing table name.
  if(result.status==="rejected")console.warn("maintenance_prune_failed",passes[index][0]);
 });
}
