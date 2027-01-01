import {decimals,minor,type Money} from "../pricing/money";

// Provider-reported amounts, not independent evidence of a customer's card statement.
export type FlightFinancials={captured?:Money;baggage?:Money;total?:Money};
function amount(value:unknown,currency:unknown,expected:string):Money|undefined{
 if(currency!==expected||typeof value!=="number"||!Number.isFinite(value)||value<0||!Number.isSafeInteger(minor(value,expected)))return undefined;
 return {amount:minor(value,expected)/10**decimals(expected),currency:expected};
}
export function readFlightFinancials(raw:any,currency:string,previous?:FlightFinancials):FlightFinancials|undefined{
 const x=raw?.booking??raw,p=x?.pricing;
 const captured=String(x?.paymentStatus??"").toLowerCase()==="completed"?amount(x?.payment?.amount,x?.payment?.currency,currency):undefined;
 const baggage=amount(p?.baggageAmount,p?.currency,currency);
 const total=amount(p?.totalAmount,p?.currency,currency);
 const result={captured:captured??previous?.captured,baggage:baggage??previous?.baggage,total:total??previous?.total};
 return Object.values(result).some(Boolean)?result:undefined;
}
export function refundBalance(booked:Money,refund:Money|null|undefined,penalty:Money|null|undefined,financials?:FlightFinancials){
 const currency=booked.currency,scale=10**decimals(currency);
 const units=(m:Money|null|undefined)=>m?.currency===currency&&Number.isFinite(m.amount)&&m.amount>=0&&Number.isSafeInteger(minor(m.amount,currency))?minor(m.amount,currency):null;
 const money=(n:number|null):Money|null=>n===null?null:{amount:n/scale,currency};
 const b=units(booked)!,c=units(financials?.captured),r=units(refund),p=units(penalty),basis=c??b;
 const gap=r===null?null:basis-r;
 const remainder=gap===null||p===null?null:gap-p;
 return {basis:money(basis)!,captured:c!==null?money(c):null,bookingDifference:c===null?null:money(Math.abs(b-c)),difference:gap!==null&&gap>=0?money(gap):null,unallocated:remainder!==null&&remainder>0?money(remainder):null,inconsistent:(gap!==null&&gap<0)||(remainder!==null&&remainder<0)};
}
