import {z} from "zod";
import {decimals,minor} from "../pricing/money";
const amount=z.number().finite().min(0).max(999999999).nullable();
export const financeEvidenceSchema=z.object({bookingId:z.uuid(),version:z.number().int().min(0).max(100000),commissionDue:amount,commissionPaid:amount,providerFees:amount,otherCosts:amount,complete:z.boolean(),evidenceRef:z.string().trim().min(3).max(150).regex(/^[\p{L}\p{N} ._:/#-]+$/u)}).refine(x=>x.commissionDue===null||x.commissionPaid===null||x.commissionPaid<=x.commissionDue).refine(x=>!x.complete||x.commissionDue!==null&&x.commissionPaid===x.commissionDue&&x.providerFees!==null&&x.otherCosts!==null);
export type FinanceEvidenceInput=z.infer<typeof financeEvidenceSchema>;
export function validEvidenceCurrency(x:FinanceEvidenceInput,currency:string){
 return [x.commissionDue,x.commissionPaid,x.providerFees,x.otherCosts].every(v=>v===null||Number.isSafeInteger(minor(v,currency))&&minor(v,currency)/10**decimals(currency)===v);
}
export function evidenceNet(e:{complete:boolean;commissionDue:number|null;commissionPaid:number|null;providerFees:number|null;otherCosts:number|null},currency:string){
 if(!e.complete||e.commissionDue===null||e.commissionPaid!==e.commissionDue||e.providerFees===null||e.otherCosts===null)return null;
 return (minor(e.commissionPaid,currency)-minor(e.providerFees,currency)-minor(e.otherCosts,currency))/10**decimals(currency);
}
export function dateWindow(from:string,to:string,maxDays=366){
 const a=Date.parse(from+"T00:00:00Z"),b=Date.parse(to+"T00:00:00Z");return Number.isFinite(a)&&Number.isFinite(b)&&a<=b&&b-a<maxDays*86400000&&new Date(a).toISOString().slice(0,10)===from&&new Date(b).toISOString().slice(0,10)===to;
}
