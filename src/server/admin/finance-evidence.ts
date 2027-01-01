import {sql} from "drizzle-orm";
import {randomUUID} from "node:crypto";
import {db} from "@/database/db";
import {AppError} from "../errors";
import {validEvidenceCurrency,type FinanceEvidenceInput} from "./finance-model";
export async function financeEvidence(id:string){
 const d=db(),r=await d.execute(sql`SELECT id,kind,status,payment_status,currency,markup FROM bookings WHERE id=${id}::uuid`);
 if(!r.rows.length)throw new AppError("NOT_FOUND",404);
 const history=await d.execute(sql`SELECT version,currency,commission_due,commission_paid,provider_fees,other_costs,complete,evidence_ref,created_at FROM booking_finance_records WHERE booking_id=${id}::uuid ORDER BY version DESC LIMIT 20`);
 return {booking:r.rows[0],history:history.rows};
}
export async function saveFinanceEvidence(actor:string,x:FinanceEvidenceInput){
 const d=db(),[b]=(await d.execute(sql`SELECT currency,status,payment_status,provider_id,updated_at,refund,refund_currency,cancellation_details FROM bookings WHERE id=${x.bookingId}::uuid`)).rows;
 if(!b)throw new AppError("NOT_FOUND",404);
 if(!b.provider_id||!["CONFIRMED","CANCELLED","CANCEL_PENDING","BOOKING_FAILED"].includes(String(b.status))||!validEvidenceCurrency(x,String(b.currency)))throw new AppError("INVALID_INPUT",400);
 if(x.complete){
  const c=b.cancellation_details as any,refund=Number(b.refund);
  const confirmed=b.status==="CONFIRMED"&&b.payment_status==="CONFIRMED";
  const cancelled=b.status==="CANCELLED"&&c?.confirmedAt&&!c?.attention&&(b.payment_status==="NO_REFUND"||b.payment_status==="REFUND_ISSUED"&&b.refund_currency===b.currency&&refund>0&&c?.refundIssuedAt&&c?.final?.destination==="original_payment"&&c?.final?.refund?.currency===b.currency&&c?.transferred?.currency===b.currency&&c?.final?.refund?.amount===refund&&c?.transferred?.amount===refund);
  if(!confirmed&&!cancelled)throw new AppError("FINANCE_UNRESOLVED",409);
 }
 const detail=JSON.stringify({version:x.version+1,currency:b.currency,commissionDue:x.commissionDue,commissionPaid:x.commissionPaid,providerFees:x.providerFees,otherCosts:x.otherCosts,complete:x.complete});
 const r=await d.execute(sql`WITH saved AS (
 INSERT INTO booking_finance_records(booking_id,version,currency,commission_due,commission_paid,provider_fees,other_costs,complete,evidence_ref,actor)
 SELECT b.id,${x.version+1},b.currency,${x.commissionDue},${x.commissionPaid},${x.providerFees},${x.otherCosts},${x.complete},${x.evidenceRef},${actor}
 FROM bookings b WHERE b.id=${x.bookingId}::uuid AND b.currency=${b.currency} AND b.status=${b.status} AND b.payment_status=${b.payment_status} AND b.cancellation_details IS NOT DISTINCT FROM ${b.cancellation_details===null?null:JSON.stringify(b.cancellation_details)}::jsonb
 AND ${x.version}=(SELECT coalesce(max(version),0) FROM booking_finance_records WHERE booking_id=b.id)
 ON CONFLICT DO NOTHING RETURNING booking_id,version
 ) INSERT INTO admin_audit(id,actor,action,target,detail)
 SELECT ${randomUUID()}::uuid,${actor},'finance.evidence_recorded',booking_id::text,${detail}::jsonb FROM saved RETURNING id`);
 if(!r.rows.length)throw new AppError("VERSION_CONFLICT",409);
 return financeEvidence(x.bookingId);
}
