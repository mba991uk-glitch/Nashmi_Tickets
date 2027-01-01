import {sql} from "drizzle-orm";
import {db} from "@/database/db";
import {filters,financialReport,type ListQuery} from "./data";
export type Period="day"|"month"|"year";
export async function financeDashboard(q:ListQuery,period:Period){
 const d=db(),where=filters(q)??sql`true`;
 const bucket=period==="year"?"YYYY":period==="month"?"YYYY-MM":"YYYY-MM-DD";
 // No cross-currency sum, no estimated margin as income, no treating a missing
 // provider amount as zero. Each evidence revision is cumulative and only the
 // latest one is used. Historic sales are first established by booking events.
 const r=await d.execute(sql`
 WITH scoped AS (SELECT * FROM bookings WHERE ${where}),
 evidence AS (SELECT DISTINCT ON (f.booking_id) f.* FROM booking_finance_records f JOIN scoped s ON s.id=f.booking_id ORDER BY f.booking_id,f.version DESC),
 facts AS (
 SELECT b.id,b.kind,b.currency,b.status,b.payment_status,b.price,to_char(b.created_at AT TIME ZONE 'UTC',${bucket}) AS bucket,
 (b.status='CONFIRMED' AND b.payment_status='CONFIRMED' OR EXISTS(SELECT 1 FROM booking_events ev WHERE ev.booking_id=b.id AND ev.status='CONFIRMED' AND ev.payment_status='CONFIRMED')) AS sold,
 CASE WHEN jsonb_typeof(b.summary->'financials'->'captured'->'amount')='number' AND b.summary->'financials'->'captured'->>'currency'=b.currency AND (b.summary->'financials'->'captured'->>'amount')::numeric>=0 THEN (b.summary->'financials'->'captured'->>'amount')::numeric
 WHEN jsonb_typeof(b.cancellation_details->'financials'->'captured'->'amount')='number' AND b.cancellation_details->'financials'->'captured'->>'currency'=b.currency AND (b.cancellation_details->'financials'->'captured'->>'amount')::numeric>=0 THEN (b.cancellation_details->'financials'->'captured'->>'amount')::numeric ELSE NULL END AS captured,
 CASE WHEN jsonb_typeof(b.summary->'commission'->'amount')='number' AND b.summary->'commission'->>'currency'=b.currency AND (b.summary->'commission'->>'amount')::numeric>=0 THEN (b.summary->'commission'->>'amount')::numeric ELSE NULL END AS quoted_commission,
 e.commission_due,e.commission_paid,e.provider_fees,e.other_costs,
 CASE WHEN e.complete AND b.status='CONFIRMED' AND b.payment_status='CONFIRMED' THEN e.commission_paid-e.provider_fees-e.other_costs
 WHEN e.complete AND b.status='CANCELLED' AND b.payment_status='NO_REFUND' AND b.cancellation_details->>'attention' IS NULL AND e.created_at>=(SELECT max(ev.created_at) FROM booking_events ev WHERE ev.booking_id=b.id AND ev.status='CANCELLED' AND ev.payment_status='NO_REFUND') THEN e.commission_paid-e.provider_fees-e.other_costs
 WHEN e.complete AND b.status='CANCELLED' AND b.payment_status='REFUND_ISSUED' AND b.refund_currency=b.currency AND b.refund>0 AND b.cancellation_details->>'refundIssuedAt' IS NOT NULL AND b.cancellation_details->>'attention' IS NULL
 AND b.cancellation_details->'final'->>'destination'='original_payment' AND b.cancellation_details->'final'->'refund'->>'currency'=b.currency AND b.cancellation_details->'transferred'->>'currency'=b.currency
 AND CASE WHEN jsonb_typeof(b.cancellation_details->'final'->'refund'->'amount')='number' AND jsonb_typeof(b.cancellation_details->'transferred'->'amount')='number' THEN (b.cancellation_details->'final'->'refund'->>'amount')::numeric=b.refund AND (b.cancellation_details->'transferred'->>'amount')::numeric=b.refund ELSE false END
 AND e.created_at>=(SELECT max(ev.created_at) FROM booking_events ev WHERE ev.booking_id=b.id AND ev.status='CANCELLED' AND ev.payment_status='REFUND_ISSUED') THEN e.commission_paid-e.provider_fees-e.other_costs
 ELSE NULL END AS net,
 (b.payment_status IN ('REFUND_REVIEW','PAYMENT_REVIEW') OR b.status='BOOKING_FAILED' AND b.payment_status='CONFIRMED') AS needs_review
 FROM scoped b LEFT JOIN evidence e ON e.booking_id=b.id AND e.currency=b.currency
 )
 SELECT currency,kind,bucket,count(*)::int AS bookings,count(*) FILTER(WHERE sold)::int AS sold_count,
 sum(price) FILTER(WHERE sold)::text AS gross_sales,sum(captured)::text AS captured,count(captured)::int AS captured_count,
 sum(quoted_commission) FILTER(WHERE status='CONFIRMED' AND payment_status='CONFIRMED')::text AS expected_commission,
 count(quoted_commission) FILTER(WHERE status='CONFIRMED' AND payment_status='CONFIRMED')::int AS expected_count,
 sum(commission_due)::text AS due,sum(commission_paid)::text AS paid,sum(commission_due-commission_paid) FILTER(WHERE commission_due IS NOT NULL AND commission_paid IS NOT NULL)::text AS outstanding,
 sum(provider_fees)::text AS fees,sum(other_costs)::text AS other_costs,sum(net)::text AS reconciled_net,count(net)::int AS net_count,
 sum(abs(price-captured)) FILTER(WHERE captured IS NOT NULL AND price<>captured)::text AS captured_difference,
 count(*) FILTER(WHERE captured IS NOT NULL AND price<>captured)::int AS difference_count,count(*) FILTER(WHERE needs_review)::int AS review_count
 FROM facts GROUP BY GROUPING SETS ((currency),(currency,kind),(currency,bucket)) ORDER BY currency,kind NULLS FIRST,bucket NULLS FIRST`);
 const prior=await financialReport(q);
 return {totals:r.rows.filter(x=>x.kind===null&&x.bucket===null),services:r.rows.filter(x=>x.kind!==null),periods:r.rows.filter(x=>x.bucket!==null),refunds:prior.refunds,period,generatedAt:new Date().toISOString()};
}
export async function financialEvidenceExport(q:ListQuery){
 const d=db(),where=filters(q)??sql`true`,r=await d.execute(sql`SELECT bookings.id,bookings.reference,bookings.kind,bookings.status,bookings.payment_status,bookings.price,bookings.currency,bookings.markup,bookings.refund,bookings.refund_currency,bookings.created_at,
 e.version,e.commission_due,e.commission_paid,e.provider_fees,e.other_costs,e.complete,e.created_at AS evidence_at
 FROM bookings LEFT JOIN LATERAL(SELECT * FROM booking_finance_records f WHERE f.booking_id=bookings.id AND f.currency=bookings.currency ORDER BY version DESC LIMIT 1)e ON true
 WHERE ${where} ORDER BY bookings.created_at DESC,bookings.id DESC LIMIT 1000 OFFSET ${(q.page-1)*1000}`);
 return {rows:r.rows,page:q.page,pageSize:1000};
}
