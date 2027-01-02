import type {OfferSummary} from "@/server/providers/nuitee/types";
import type {Lang} from "@/translations";

type Terms=Pick<OfferSummary,"refundable"|"changeable"|"fareMessages">;
type Condition="allowed"|"restricted"|"prohibited"|"unknown"|"conflict";
type Category="refund"|"change";
// Only complete, unambiguous provider messages are folded into the two rows.
// Never use substring matches: an exception or fee may change the meaning.
const known=new Map<string,{category:Category;allowed:boolean}>([
 ["non-refundable ticket",{category:"refund",allowed:false}],
 ["non-changeable ticket",{category:"change",allowed:false}],
 ["refundable ticket",{category:"refund",allowed:true}],
 ["changeable ticket",{category:"change",allowed:true}]
]);
const normalize=(text:string)=>text.trim().replace(/\s+/g," ").replace(/[‐‑–]/g,"-").replace(/[.!]$/,"").toLowerCase();
export function fareConditions(terms:Terms){
 const messages=[...new Set((terms.fareMessages??[]).filter(m=>typeof m==="string").map(m=>m.trim()).filter(Boolean))];
 const entries=messages.map(text=>({text,match:known.get(normalize(text))}));
 function status(category:Category,flag:boolean|null|undefined):Condition{
  const values=entries.filter(e=>e.match?.category===category).map(e=>e.match!.allowed);
  if(values.includes(true)&&values.includes(false)||typeof flag==="boolean"&&values.some(v=>v!==flag))return "conflict";
  if(values.includes(false))return "prohibited";
  if(values.includes(true)||flag===true)return "allowed";
  if(flag===false)return category==="refund"?"restricted":"prohibited";
  return "unknown";
 }
 const refund=status("refund",terms.refundable),change=status("change",terms.changeable);
 // Preserve every non-redundant original note, including messages that conflict
 // with structured fields; only these exact recognized statements are deduplicated.
 const notes=entries.filter(e=>!e.match||(e.match.category==="refund"?refund:change)==="conflict").map(e=>e.text);
 return {refund,change,notes,expandable:notes.length>2||notes.some(n=>n.length>120)};
}
export function fareConditionText(category:Category,state:Condition,lang:Lang){
 const copy:Record<Condition,[string,string]>={
  allowed:category==="refund"?["قابلة للاسترداد وفق شروط السعر","Refundable under fare conditions"]:["يمكن طلب التغيير وفق شروط السعر","Changes permitted subject to fare rules"],
  restricted:["تطبق قيود على الاسترداد","Refund restrictions apply"],
  prohibited:category==="refund"?["التذكرة غير قابلة للاسترداد","Non-refundable ticket"]:["التغيير غير مسموح وفق العرض","Changes not permitted under this offer"],
  unknown:["غير موضح من المزود","Not specified by the provider"],
  conflict:["شروط متعارضة في العرض؛ يلزم التحقق","Conflicting fare conditions; verification needed"]
 };
 return copy[state][lang==="ar"?0:1];
}
