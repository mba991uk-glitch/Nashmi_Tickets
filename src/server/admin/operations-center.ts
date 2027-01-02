import {sql} from "drizzle-orm";
import {db} from "@/database/db";
export async function operationsCenter(){
 const d=db();
 const results=await d.execute(sql`SELECT
 (SELECT count(*)::int FROM bookings WHERE status IN ('BOOKING_PENDING','PAYMENT_PENDING','CANCEL_PENDING') AND updated_at<now()-interval '15 minutes') AS overdue,
 (SELECT count(*)::int FROM bookings WHERE payment_status='PAYMENT_REVIEW' OR status='BOOKING_FAILED' AND payment_status='CONFIRMED') AS payment_review,
 (SELECT count(*)::int FROM bookings WHERE payment_status='REFUND_REVIEW') AS refund_review,
 (SELECT count(*)::int FROM bookings WHERE payment_status='REFUND_PENDING') AS refund_pending,
 (SELECT count(*)::int FROM email_events WHERE status IN ('NEEDS_RETRY','DELIVERY_REVIEW','SENDING')) AS email_attention,
 (SELECT count(*)::int FROM booking_document_jobs WHERE status IN ('DOCUMENT_REVIEW','WAITING','RUNNING')) AS document_attention,
 (SELECT count(*)::int FROM booking_service_requests WHERE status NOT IN ('CLOSED','REJECTED')) AS service_requests,
 (SELECT count(*)::int FROM bookings WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(summary->'providerUpdates'->'notices')='array' THEN summary->'providerUpdates'->'notices' ELSE '[]'::jsonb END) n WHERE n->>'review'='true')) AS provider_review`);
 const usage=await d.execute(sql`SELECT operation,sum(requests)::int AS requests,sum(failures)::int AS failures,sum(transport_failures)::int AS transport_failures,sum(rate_limited)::int AS rate_limited,round(sum(latency_ms)::numeric/nullif(sum(requests),0))::int AS avg_ms,max(last_at) AS last_at FROM provider_usage_daily WHERE day>=(now() AT TIME ZONE 'UTC')::date-6 GROUP BY operation ORDER BY requests DESC`);
 const last=await d.execute(sql`SELECT operation,last_status,last_at FROM provider_usage_daily ORDER BY last_at DESC LIMIT 1`);
 const issues=await d.execute(sql`SELECT id,reference,kind,status,payment_status,updated_at FROM bookings WHERE payment_status IN ('PAYMENT_REVIEW','REFUND_REVIEW','REFUND_PENDING') OR status='BOOKING_FAILED' AND payment_status='CONFIRMED' OR status IN ('BOOKING_PENDING','PAYMENT_PENDING','CANCEL_PENDING') AND updated_at<now()-interval '15 minutes' ORDER BY updated_at ASC LIMIT 30`);
 return {counts:results.rows[0],usage:usage.rows,last:last.rows[0]??null,issues:issues.rows,generatedAt:new Date().toISOString()};
}
