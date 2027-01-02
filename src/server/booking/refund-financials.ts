import {decimals,minor,markup,type Money} from "../pricing/money";

// Provider-reported amounts, not independent evidence of a customer's card statement.
export type FlightFinancials={captured?:Money;baggage?:Money;seats?:Money;services?:Money;subtotal?:Money;total?:Money};
function amount(value:unknown,currency:unknown,expected:string):Money|undefined{
 if(currency!==expected||typeof value!=="number"||!Number.isFinite(value)||value<0||!Number.isSafeInteger(minor(value,expected)))return undefined;
 return {amount:minor(value,expected)/10**decimals(expected),currency:expected};
}
export function readFlightFinancials(raw:any,currency:string,previous?:FlightFinancials):FlightFinancials|undefined{
 const x=raw?.booking??raw,p=x?.pricing;
 const captured=String(x?.paymentStatus??"").toLowerCase()==="completed"?amount(x?.payment?.amount,x?.payment?.currency,currency):undefined;
 const baggage=amount(p?.baggageAmount,p?.currency,currency);
 const total=amount(p?.totalAmount,p?.currency,currency);
 const seats=amount(p?.seatsAmount,p?.currency,currency)??previous?.seats,services=amount(p?.servicesAmount,p?.currency,currency)??previous?.services,subtotal=amount(p?.subtotal,p?.currency,currency)??previous?.subtotal;
 const result={captured:captured??previous?.captured,baggage:baggage??previous?.baggage,total:total??previous?.total,...(seats?{seats}:{}),...(services?{services}:{}),...(subtotal?{subtotal}:{})};
 return Object.values(result).some(Boolean)?result:undefined;
}
export function refundBalance(booked:Money,refund:Money|null|undefined,penalty:Money|null|undefined,financials?:FlightFinancials,bookingMarkup?:number){
 const currency=booked.currency,scale=10**decimals(currency);
 const units=(m:Money|null|undefined)=>m?.currency===currency&&Number.isFinite(m.amount)&&m.amount>=0&&Number.isSafeInteger(minor(m.amount,currency))?minor(m.amount,currency):null;
 const money=(n:number|null):Money|null=>n===null?null:{amount:n/scale,currency};
 const b=units(booked)!,c=units(financials?.captured),r=units(refund),p=units(penalty);
 // Only recognise a retained margin when the original booking percentage explains
 // the entire signed difference exactly in currency minor units. Never use today's settings.
 const hasServices=[financials?.services,financials?.baggage,financials?.seats].some(m=>(units(m)??0)>0);
 const recognizedMargin=!hasServices&&c!==null&&b>=c&&bookingMarkup!==undefined&&Number.isFinite(bookingMarkup)&&bookingMarkup>=0&&bookingMarkup<=50&&
  minor(markup(money(c)!,bookingMarkup).amount,currency)===b?b-c:0;
 // Nuitée documents refund and penalty as selling-side amounts. A complete
 // selling-side outcome can include the margin; never subtract it again.
 const sellingSide=r!==null&&p!==null&&r+p===b;
 const basis=sellingSide?b:c??b;
 const retained=sellingSide?0:recognizedMargin;
 const gap=r===null?null:basis-r;
 const remainder=gap===null||p===null?null:gap-p;
 const fee=recognizedMargin>0&&r!==null&&p!==null&&c!==null&&r+p===c?recognizedMargin:0;
 const unexplainedDisplay=r!==null&&p!==null&&b-r-p-fee>0?money(b-r-p-fee):null;
 return {unexplainedDisplay,basis:money(basis)!,captured:c!==null?money(c):null,bookingDifference:c===null?null:money(Math.abs(b-c)),retainedMargin:money(retained),platformFee:fee>0?money(fee):null,unexplainedBookingDifference:c===null?null:money(Math.abs(b-c-recognizedMargin)),difference:gap!==null&&gap>=0?money(gap):null,unallocated:remainder!==null&&remainder>0?money(remainder):null,inconsistent:(gap!==null&&gap<0)||(remainder!==null&&remainder<0)};
}
