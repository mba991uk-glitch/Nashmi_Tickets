import {readFlightFinancials,refundBalance,type FlightFinancials} from "./refund-financials";
import {round,minor,type Money} from "../pricing/money";
export type Destination="original_payment"|"agency_deposit"|"voucher"|"bsp_settlement"|"manual"|"unknown";
export type Quote={paid:Money;refund:Money;penalty:Money|null;eligibility:"full"|"partial"|"none";confidence:"confirmed"|"estimated"|"heuristic";destination:Destination;expiresAt:number;estimated:true;financials?:FlightFinancials;platformFee?:Money|null;originalServices?:{baggage?:Money;seats?:Money;total?:Money}};
export type RefundObservation={at:string;source:"cancel_response"|"provider_read"|"customer_consent";status:string;paymentStatus:string;refund:Money|null;penalty:Money|null;transferred:Money|null;captured:Money|null;destination:Destination;attention:string|null;revision:number};
export type CancellationDetails={history?:RefundObservation[];providerAudit?:Record<string,string|number|boolean>;requestedAt:string|null;confirmedAt:string|null;checkedAt:string|null;quote:Quote|null;final:{refund:Money|null;penalty:Money|null;destination:Destination}|null;transferred?:Money|null;refundIssuedAt:string|null;refundOutcomeConfirmedAt?:string|null;sandbox?:boolean;platformFee?:Money|null;accountingReview?:boolean;unitemizedDifference?:Money|null;originalServices?:{baggage?:Money;seats?:Money;total?:Money};attention:string|null;refundRevision?:number;financials?:FlightFinancials};
export const destination=(v:unknown):Destination=>["original_payment","agency_deposit","voucher","bsp_settlement","manual"].includes(String(v))?v as Destination:"unknown";
export function validProviderMoney(amount:unknown,currency:unknown,paid:Money):Money|null{
 if(typeof amount!=="number"||!Number.isFinite(amount)||amount<0||amount>=1e12||currency!==paid.currency||!Number.isSafeInteger(minor(amount,paid.currency))||round(amount,paid.currency)!==amount)return null;
 return {amount,currency:paid.currency};
}
export function validMoney(amount:unknown,currency:unknown,paid:Money):Money|null{
 if(typeof amount!=="number"||!Number.isFinite(amount)||amount<0||currency!==paid.currency||!Number.isSafeInteger(minor(amount,paid.currency))||minor(amount,paid.currency)>minor(paid.amount,paid.currency)||round(amount,paid.currency)!==amount)return null;
 return {amount:round(amount,paid.currency),currency:paid.currency};
}
export function makeQuote(paid:Money,refund:Money,penalty:Money|null,confidence:Quote["confidence"],dest:Destination,expiresAt:number):Quote{
 return {paid,refund,penalty,eligibility:refund.amount===0?"none":minor(refund.amount,paid.currency)===minor(paid.amount,paid.currency)?"full":"partial",confidence,destination:dest,expiresAt,estimated:true};
}
export function flightQuote(items:unknown,paid:Money,now=Date.now(),financials?:FlightFinancials,bookingMarkup?:number):Quote|null{
 if(!Array.isArray(items)||items.length!==1)return null;
 const x=items[0];if(!x||!["confirmed","estimated","heuristic"].includes(x.confidence))return null;
 // Nuitee may omit expiresAt. A fresh quote is valid for local display for at most 60 seconds; confirmation always re-reads the provider.
 if(x.expiresAt!=null&&typeof x.expiresAt!=="string")return null;
 const expiresAt=x.expiresAt==null?now+60000:Math.min(Date.parse(x.expiresAt),now+300000);
 if(!Number.isFinite(expiresAt)||expiresAt<=now)return null;
 const refund=validMoney(x.refund?.display?.amount,x.refund?.display?.currency,paid);
 if(!refund||refund.amount>0&&x.isRefundable===false&&x.isVoidable===false)return null;
 const penalty=x.penalty?.display==null?null:validMoney(x.penalty.display.amount,x.penalty.display.currency,paid);
 if(x.penalty?.display!=null&&!penalty||refund.amount===paid.amount&&penalty&&penalty.amount>0)return null;
 const balance=refundBalance(paid,refund,penalty,financials,bookingMarkup);
 // The documented quote is selling-side. validMoney already bounds it by the booking total.
 const result=makeQuote(paid,refund,penalty,x.confidence,destination(x.destination),expiresAt);
 return {...result,eligibility:refund.amount===0?"none":minor(refund.amount,paid.currency)===minor(paid.amount,paid.currency)&&!balance.inconsistent?"full":"partial",...(financials?{financials}:{}),platformFee:balance.platformFee,originalServices:{baggage:financials?.baggage,seats:financials?.seats,total:financials?.services}};
}
export function sameQuote(a:Quote,b:Quote){const key=(q:Quote)=>[q.paid.amount,q.paid.currency,q.refund.amount,q.refund.currency,q.penalty?.amount??null,q.penalty?.currency??null,q.eligibility,q.confidence,q.destination,q.platformFee?.amount??null,q.platformFee?.currency??null,...(["captured","baggage","seats","services","subtotal","total"] as const).flatMap(k=>[q.financials?.[k]?.amount??null,q.financials?.[k]?.currency??null])];return JSON.stringify(key(a))===JSON.stringify(key(b))}
export function hotelRefund(price:number,currency:string,p:any[],now=Date.now()):number|null{
 if(!p.length)return null;
 if(p.some(x=>x.tag==="NRFN"&&Array.isArray(x.rules)&&!x.rules.length))return p.every(x=>x.tag==="NRFN"&&Array.isArray(x.rules)&&!x.rules.length)?0:null;
 let penalty=0;
 for(const x of p){
  if(!["RFN","NRFN"].includes(x.tag)||!Array.isArray(x.rules)||!x.rules.length)return null;
  // Do not interpret percentages or local hotel times as fixed UTC charges.
  if(x.rules.some((r:any)=>r.type&&r.type!=="amount"||r.timezone&&!["UTC","GMT"].includes(r.timezone)&&!/(Z|[+-]\d\d:\d\d)$/.test(r.cancelTime)))return null;
  const parsed=x.rules.map((r:any)=>({time:typeof r.cancelTime==="string"?Date.parse(r.cancelTime.replace(" ","T")+(/Z$|[+-]\d\d:\d\d$/.test(r.cancelTime)?"":"Z")):NaN,amount:r.amount,currency:r.currency})).sort((a:any,b:any)=>b.time-a.time);
  if(parsed.some((r:any)=>!Number.isFinite(r.time)||r.currency!==currency||!Number.isFinite(r.amount)||r.amount<0))return null;
  penalty+=parsed.find((r:any)=>r.time<=now)?.amount??0;
 }
 return minor(penalty,currency)>minor(price,currency)?null:round(Math.max(0,price-penalty),currency);
}
export function initialDetails(quote:Quote|null,requestedAt:string|null=null):CancellationDetails{return {quote,...(quote?.financials?{financials:quote.financials}:{}),requestedAt,confirmedAt:null,checkedAt:null,final:null,refundIssuedAt:null,attention:null}}
export function cancellationOutcome(raw:any,paid:Money,previous:CancellationDetails,kind:string,now=new Date().toISOString(),bookingMarkup?:number){
 const x=raw?.booking??raw;
 const financials=kind==="flights"?readFlightFinancials(raw,paid.currency,previous.financials??previous.quote?.financials):undefined;
 if(financials)previous={...previous,financials};
 if(kind==="flights"&&x){
  // Keep a narrow snapshot of reconciliation evidence, never payment credentials or customer data.
  const audit:Record<string,string|number|boolean>={};
  for(const [section,item] of Object.entries({booking:x,payment:x.payment,pricing:x.pricing,cancellation:x.cancellation,refund:x.refund,margin:x.pricing?.margin})){
   if(!item||typeof item!=="object")continue;
   for(const [key,value] of Object.entries(item)){
    if(!/^[a-zA-Z_]{1,48}$/.test(key)||!/amount|currency|status|refund|margin|fee|commission|markup|penalty|total|baggage|tax|destination|price|fare|base/i.test(key))continue;
    const field=section+"."+key;
    if(typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<1e7||typeof value==="boolean")audit[field]=value;
    else if(typeof value==="string"&&/^(paymentStatus|refundStatus|status|currency|refund_type|destination|refundedAt)$/i.test(key)&&/^[a-z0-9_.:+-]{1,40}$/i.test(value))audit[field]=value;
    else audit[field]=value==null?"absent":"present";
   }
  }
  previous={...previous,providerAudit:audit};
 }
 const basis=refundBalance(paid,null,null,financials,bookingMarkup).basis;
 const status=String(x?.status??x?.bookingStatus??x?.order?.status??"").toUpperCase();
 const confirmed=["CANCELLED","CANCELLED_WITH_CHARGES","CANCELED"].includes(status);
 if(!confirmed)return {status:previous.confirmedAt?"CANCELLED":"CANCEL_PENDING",details:{...previous,checkedAt:now,attention:previous.confirmedAt?previous.attention:"awaiting_provider"},paymentStatus:null};
 const c=x?.cancellation??x;
 const cur=c?.currency??x?.currency;
 const readMoney=kind==="flights"?validProviderMoney:validMoney;
 let refund=readMoney(c?.refund_amount,cur,paid),penalty=readMoney(c?.cancellation_fee,cur,paid);
 // The cancel response establishes the entitlement. Hotel GET reports a
 // cumulative transfer, never a new entitlement or a fee.
 const hotel=kind==="hotels";
 // Never treat the cancellation entitlement as a transfer. Only explicit provider evidence qualifies.
 const flight=kind==="flights";
 const reported=(hotel||flight)&&(x.paymentStatus==="refunded"||x.amountRefunded>0||!!x.refundedAt);
 const transfer=reported?validMoney(x.amountRefunded,x.currency,paid):null;
 const transferred=transfer?.amount===x.amountRefunded?transfer:null;
 const prior=previous.final;
 const conflictingDue=hotel&&c.refund_amount!=null&&(
  !refund||refund.amount!==c.refund_amount||
  (prior?.refund!=null&&(refund.amount!==prior.refund.amount||refund.currency!==prior.refund.currency))
 );
 const conflictingFee=hotel&&c.cancellation_fee!=null&&(
  !penalty||penalty.amount!==c.cancellation_fee||
  (prior?.penalty!=null&&prior.penalty.amount!==penalty.amount)
 );
 if(hotel&&prior?.refund){
  refund=prior.refund;
  penalty=prior.penalty??penalty;
 }
 // A zero/zero response is often a placeholder while the airline computes refund.
 if(refund?.amount===0&&(!penalty||penalty.amount===0)&&!(flight&&c?.refund_type==="none"&&penalty))refund=null;
 if(!flight&&refund?.amount===0&&penalty&&minor(penalty.amount,paid.currency)<minor(basis.amount,paid.currency)&&c?.refund_type!=="none")refund=null;
 // A sparse provider read can preserve a previously reported complete result,
 // but must not fabricate a new pair by combining incompatible observations.
 const freshRefund=refund,freshPenalty=penalty;
 const sparseConflict=flight&&!!previous.final?.refund&&(
  freshRefund===null&&freshPenalty!==null&&freshPenalty.amount!==0&&freshPenalty.amount!==previous.final.penalty?.amount||
  freshRefund!==null&&freshPenalty===null&&freshRefund.amount!==previous.final.refund.amount);
 if(refund===null&&previous.final?.refund){refund=previous.final.refund;penalty=previous.final.penalty}
 else if(flight&&refund&&penalty===null&&previous.final?.refund?.amount===refund.amount)penalty=previous.final.penalty;
 const dest=destination(c?.destination??previous.final?.destination??(kind==="hotels"?"original_payment":"unknown"));

 const balance=refundBalance(paid,refund,penalty,financials,bookingMarkup);
 const changed=!!prior?.refund&&!!refund&&(
  prior.refund.amount!==refund.amount||prior.refund.currency!==refund.currency||
  prior.penalty?.amount!==penalty?.amount||prior.penalty?.currency!==penalty?.currency||prior.destination!==dest
 );
 const refundRevision=(previous.refundRevision??0)+(changed?1:0);
 const invalidReportedMoney=(c?.refund_amount!=null&&!readMoney(c.refund_amount,cur,paid))||(c?.cancellation_fee!=null&&!readMoney(c.cancellation_fee,cur,paid));
 const conflict=conflictingDue||conflictingFee||(!flight&&previous.attention==="entitlement_conflict")||sparseConflict;
 const discrepancy=flight&&!!refund&&(!!balance.unallocated||!!balance.unexplainedBookingDifference?.amount);
 const flightEvidence=!flight||(
  typeof x.bookingId==="string"&&x.bookingId.length>0&&!!penalty&&
  !!previous.requestedAt&&Date.parse(x.refundedAt)>=Date.parse(previous.requestedAt)
 );
 // Documented final flight cancellation establishes a refund outcome, not
 // a bank transfer. Do not put an otherwise valid outcome into review only
 // because the flight API does not expose a separate transfer confirmation.
 const accountingReview=flight&&!!refund&&!!penalty&&(discrepancy||balance.inconsistent);
 const outcomeConfirmed=flight&&!!refund&&!!penalty&&!invalidReportedMoney&&!conflict;
 const outcomeAt=outcomeConfirmed?(changed?now:previous.refundOutcomeConfirmedAt??now):null;
 const previousTransferValid=!!prior&&!!previous.refundIssuedAt&&verifiedTransfer(previous)&&!changed&&!reported;

 const issuedNow=flightEvidence&&!invalidReportedMoney&&!conflict&&(flight?outcomeConfirmed:!balance.inconsistent&&!balance.unallocated)&&dest==="original_payment"&&
  !!refund&&!!transferred?.amount&&
  transferred.amount===refund.amount&&transferred.currency===refund.currency&&
  x.paymentStatus==="refunded"&&validRefundDate(x.refundedAt,now);
 const issued=issuedNow||flight&&previousTransferValid&&outcomeConfirmed&&dest==="original_payment";
 const mismatch=conflict||invalidReportedMoney||reported||previous.attention==="transfer_mismatch"||flight&&!!previous.refundIssuedAt&&changed;
 const paymentStatus=issued?"REFUND_ISSUED":mismatch||!flight&&balance.inconsistent?"REFUND_REVIEW":
  refund?.amount===0&&(!flight||outcomeConfirmed)?"NO_REFUND":flight&&!outcomeConfirmed||refund&&dest==="original_payment"?"REFUND_PENDING":"REFUND_REVIEW";
 const attention=issued?null:conflict?"entitlement_conflict":invalidReportedMoney?"invalid_provider_amount":mismatch?"transfer_mismatch":
  paymentStatus==="REFUND_REVIEW"?"refund_review":null;
 return {status:"CANCELLED",paymentStatus,details:{...previous,transferred:transferred??previous.transferred??null,
  refundIssuedAt:issued?(issuedNow?x.refundedAt:previous.refundIssuedAt):null,...(flight?{refundOutcomeConfirmedAt:outcomeAt,platformFee:balance.platformFee,accountingReview,unitemizedDifference:balance.unexplainedDisplay,originalServices:{baggage:financials?.baggage,seats:financials?.seats,total:financials?.services}}:{}),confirmedAt:previous.confirmedAt??now,checkedAt:now,refundRevision,
  final:{refund,penalty,destination:dest},attention}};
}
function validRefundDate(value:unknown,now:string){
 return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)&&Date.parse(value)<=Date.parse(now);
}
export function verifiedTransfer(details:CancellationDetails){
 const due=details.final?.refund,actual=details.transferred;
 return !details.attention&&details.final?.destination==="original_payment"&&!!due&&!!actual&&
  actual.amount>0&&actual.amount===due.amount&&actual.currency===due.currency&&
  validRefundDate(details.refundIssuedAt,new Date().toISOString());
}

// Operational history, not a bank or agency settlement ledger. Persist in the same
// optimistic update as the financial state, so retries cannot duplicate observations.
export function recordRefundObservation(details:CancellationDetails,status:string,paymentStatus:string,source:RefundObservation["source"],at:string):CancellationDetails{
 const entry:RefundObservation={at,source,status,paymentStatus,refund:details.final?.refund??null,penalty:details.final?.penalty??null,transferred:details.transferred??null,captured:details.financials?.captured??null,destination:details.final?.destination??"unknown",attention:details.attention??null,revision:details.refundRevision??0};
 const history=details.history??[];
 const key=(v:RefundObservation)=>JSON.stringify([v.status,v.paymentStatus,v.refund?.amount,v.refund?.currency,v.penalty?.amount,v.penalty?.currency,v.transferred?.amount,v.transferred?.currency,v.captured?.amount,v.captured?.currency,v.destination,v.attention,v.revision]);
 return {...details,history:history.length&&key(history[history.length-1])===key(entry)?history:[...history,entry].slice(-50)};
}
