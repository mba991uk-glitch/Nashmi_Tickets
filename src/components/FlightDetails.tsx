"use client";
import {PlaneTakeoff,Plane,Luggage,Briefcase,Clock,ArrowRight,ArrowLeft,Ticket,CalendarDays,Info,Circle,ArrowLeftRight,RotateCcw,ChevronDown} from "lucide-react";
import {useEffect,useState} from "react";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import {fareConditions,fareConditionText} from "@/shared/fare-conditions";
import {airportChoice,type AirportLocation} from "@/shared/destinations";
import type {Offer,OfferSummary,Segment,BaggageAllowance} from "@/server/providers/nuitee/types";
export function bagLabel(type:string,t:(a:string,b:string)=>string){
 const kind=type.toLowerCase();
 return /personal|small/.test(kind)?t("حقيبة شخصية","Personal item"):/cabin|carry|hand/.test(kind)?t("حقيبة المقصورة","Cabin baggage"):/checked|hold/.test(kind)?t("حقيبة الشحن","Checked baggage"):t("أمتعة","Baggage")
}
export function allowanceText(b:BaggageAllowance,t:(a:string,b:string)=>string){
 const parts=[b.pieces===undefined?"":b.pieces===0?t("غير مشمولة","Not included"):`${b.pieces} ${t("قطعة","piece(s)")}`,b.weight===undefined?"":`${b.weight} ${t("كغ","kg")}`].filter(Boolean);
 return parts.join(" · ")||t("الوزن والعدد غير محددين","Weight and quantity unspecified")
}
export {matchingFlightFares as matchingFares} from "@/shared/flight";
export function durationText(minutes:number,t:(a:string,b:string)=>string){const h=Math.floor(minutes/60),m=minutes%60;if(h&&m)return `${h} ${t(h===1?"ساعة":"ساعات","h")} ${t("و","")} ${m} ${t("دقيقة","m")}`.replace("  "," ");if(h)return `${h} ${t(h===1?"ساعة":"ساعات","h")}`;return `${m} ${t("دقيقة","m")}`}
const zoned=(v:string)=>/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v);
export function layoverMinutes(previous:Segment,next:Segment){
 const p=previous.arrival,n=next.departure;
 const bothZoned=zoned(p)&&zoned(n),bothLocal=!zoned(p)&&!zoned(n)&&previous.destination===next.origin;
 if(!bothZoned&&!bothLocal)return null;
 const a=Date.parse(bothLocal?p+"Z":p),b=Date.parse(bothLocal?n+"Z":n);
 return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.round((b-a)/60000):null
}
export function journeyMinutes(segments:Segment[]){
 if(!segments.length)return 0;
 if(segments.length===1)return segments[0].minutes>0?segments[0].minutes:0;
 if(segments.every(s=>Number.isFinite(s.minutes)&&s.minutes>0)){
  let total=segments.reduce((n,s)=>n+s.minutes,0);
  for(let i=1;i<segments.length;i++){const wait=layoverMinutes(segments[i-1],segments[i]);if(wait===null)return 0;total+=wait;}
  return total;
 }
 return 0;
}
function dateText(value:string,lang:string){const d=new Date(value.slice(0,10)+"T12:00Z");return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(lang==="ar"?"ar":"en-GB",{calendar:"gregory",day:"numeric",month:"short",year:"numeric",numberingSystem:"latn",timeZone:"UTC"}).format(d):value.slice(0,10)}
function useAirportNames(segments:Segment[]){const {lang,settings}=usePreferences();const [names,setNames]=useState<Record<string,string>>({});const codes=Array.from(new Set(segments.flatMap(s=>[s.origin,s.destination]))).join(",");useEffect(()=>{let alive=true;const list=codes?codes.split(","):[];Promise.all(list.map(async code=>{const known=settings.destinations.find(d=>d.code===code);if(known)return [code,lang==="ar"?known.ar:known.en] as const;try{const r=await api<{airports:AirportLocation[]}>("airports?q="+encodeURIComponent(code));const found=r.airports.find(a=>a.code===code);return [code,found?airportChoice(found,lang).label:code] as const}catch{return [code,code] as const}})).then(rows=>{if(alive)setNames(Object.fromEntries(rows))});return()=>{alive=false}},[codes,lang,settings.destinations]);return names}
function ReviewPoint({time,code,name,date,departure}:{time:string;code:string;name:string;date?:string;departure:boolean}){
 const {t,lang}=usePreferences();
 return <div className="review-point"><span className="review-point-label">{departure?t("الإقلاع","Departure"):t("الوصول","Arrival")}</span><strong dir="ltr">{time.slice(11,16)}</strong><b dir="ltr">{code}</b><span className="review-place" dir="auto">{name!==code?name:""}</span>{date&&<small>{dateText(date,lang)}</small>}</div>
}
function ItineraryTimeline({segments,names,label}:{segments:Segment[];names:Record<string,string>;label:string}){
 const {t,lang}=usePreferences();if(!segments.length)return null;
 const total=journeyMinutes(segments),stops=segments.length-1+segments.reduce((n,s)=>n+(s.stopCount??0),0),first=segments[0];
 return <div className="itinerary-group review-ticket">
  <h4>{label}</h4>
  <div className="review-ticket-meta"><span><CalendarDays size={15}/>{dateText(first.departure,lang)}</span><div className="review-duration"><span><Clock size={14}/>{total>0?durationText(total,t):t("المدة الإجمالية غير محددة","Total duration unspecified")}</span><span>{stops===0?t("مباشرة","Nonstop"):stops===1?t("توقف واحد","1 stop"):stops+" "+t("توقفات","stops")}</span></div></div>
  {segments.map((s,i)=>{const prev=segments[i-1],transfer=i>0&&prev.destination!==s.origin,wait=i>0?layoverMinutes(prev,s):null;
   return <div className="review-segment" key={i}>
    {i>0&&<div className="layover-card">{transfer?<ArrowLeftRight size={19}/>:<Clock size={19}/>}<div><b>{transfer?t("انتقال بين مطارين","Airport transfer"):t("انتظار وتبديل طائرة في","Layover and plane change in")}</b><span>{transfer?prev.destination+" – "+s.origin:(names[s.origin]??s.origin)+" ("+s.origin+")"}{wait!==null?" · "+durationText(wait,t):" · "+t("المدة غير محددة","Duration unspecified")}</span></div></div>}
    <div className="review-route">
     <ReviewPoint time={s.departure} code={s.origin} name={s.originName??names[s.origin]??s.origin} date={i>0||stops>0?s.departure:undefined} departure/>
     <div className="review-course" aria-hidden="true"><i/><Plane size={24} fill="currentColor"/><i/></div>
     <ReviewPoint time={s.arrival} code={s.destination} name={s.destinationName??names[s.destination]??s.destination} date={stops>0||s.arrival.slice(0,10)!==s.departure.slice(0,10)?s.arrival:undefined} departure={false}/>
    </div>
    <div className="review-flight"><PlaneTakeoff size={17}/><span><bdi>{s.carrier}</bdi> <bdi>{s.flight}</bdi></span>{stops>0&&s.minutes>0&&<small><Clock size={14}/>{durationText(s.minutes,t)}</small>}</div>{s.operatingCarrier&&<p className="muted">{t("تشغّل الرحلة","Operated by")} <bdi>{s.operatingCarrier} {s.operatingFlight}</bdi></p>}
   </div>
  })}
 </div>
}
export function FlightFareConditions({summary}:{summary:OfferSummary}){
 const {t,lang}=usePreferences();const {refund,change,notes,expandable}=fareConditions(summary);
 const noteList=<ul className="fare-terms-notes">{notes.map(m=><li key={m} dir="auto">{m}</li>)}</ul>;
 return <section className="fare-terms-card" aria-label={t("شروط التذكرة","Fare conditions")}>
  <h3><Ticket size={21} aria-hidden="true"/>{t("شروط التذكرة","Fare conditions")}</h3>
  <dl className="fare-terms-rows">
   <div className="fare-terms-row"><dt><RotateCcw size={19} aria-hidden="true"/>{t("الاسترداد","Refund")}</dt><dd>{fareConditionText("refund",refund,lang)}</dd></div>
   <div className="fare-terms-row"><dt><ArrowLeftRight size={19} aria-hidden="true"/>{t("تغيير الرحلة","Flight changes")}</dt><dd>{fareConditionText("change",change,lang)}</dd></div>
  </dl>
  {notes.length>0&&(expandable?<details className="fare-terms-extra" key={JSON.stringify(notes)}><summary><span>{t("شروط إضافية من المزود","Additional provider conditions")} ({notes.length})</span><ChevronDown size={18} aria-hidden="true"/></summary>{noteList}</details>:<div className="fare-terms-extra"><h4>{t("شروط إضافية من المزود","Additional provider conditions")}</h4>{noteList}</div>)}
 </section>
}
export function FlightDetails({summary,alternatives,onSelect,onContinue,busy}:{summary:OfferSummary;alternatives:Offer[];onSelect?:(o:Offer)=>void;onContinue:()=>void;busy:boolean}){
 const {t,format,lang}=usePreferences();const segments=summary.segments??[],directions=Array.from(new Set(segments.map(s=>s.direction)));
 const groups=directions.map(d=>({label:d.toUpperCase()==="OUTBOUND"?t("رحلة الذهاب","Outbound"):d.toUpperCase()==="INBOUND"?t("رحلة العودة","Return"):t("مسار الرحلة","Flight itinerary"),segments:segments.filter(s=>s.direction===d)}));
 const airportNames=useAirportNames(segments);const passenger=(b:BaggageAllowance)=>b.passengerType==="ADT"?t("بالغ","Adult"):b.passengerType==="CHD"?t("طفل","Child"):b.passengerType==="INF"?t("رضيع","Infant"):b.passengerType==="ALL"?t("لكل مسافر","Per traveller"):b.passengerType?t("نوع المسافر: ","Passenger type: ")+b.passengerType:t("نوع المسافر غير محدد","Passenger type unspecified");
 return <div className="flight-details"><h3><PlaneTakeoff size={21}/>{t("تفاصيل الرحلة","Flight details")}</h3>{groups.map((g,i)=><ItineraryTimeline key={i} label={g.label} segments={g.segments} names={airportNames}/>)}{!groups.length&&<p className="review-missing">{t("تفاصيل المقاطع غير محددة في العرض.","Segment details are not specified in the offer.")}</p>}{summary.fare?.family&&<div className="fare-condition"><Ticket size={19}/><span>{t("فئة السعر","Fare family")}: <bdi>{summary.fare.family}</bdi></span></div>}{summary.fare?.mixedCabin&&<p className="warning">{t("تختلف درجة السفر بين المقاطع","Cabin class differs by segment")}</p>}{summary.segmentFares?.length?<div className="allowances">{summary.segmentFares.map((f,i)=>{const s=segments.find(v=>v.segmentKey===f.segmentKey);return s?<div className="allowance" key={i}><Ticket size={18}/><div><bdi>{s.origin} – {s.destination}</bdi><p dir="auto">{[f.cabin,f.family].filter(Boolean).join(" · ")}</p></div></div>:null})}</div>:null}<h3><Luggage size={21}/>{t("الأمتعة المشمولة بالسعر","Baggage included in the fare")}</h3>{summary.baggage?.length?<div className="allowances">{summary.baggage.map((b,i)=><div className="allowance" key={i}><Briefcase size={23}/><div><b>{bagLabel(b.type,t)}</b><p>{allowanceText(b,t)}</p>{passenger(b)&&<small>{passenger(b)}</small>}{b.segmentKeys?.length?<small>{segments.filter(s=>b.segmentKeys!.includes(s.segmentKey??"")).map(s=>s.origin+" – "+s.destination).join("، ")||t("لمقاطع محددة بحسب العرض","For specified flight segments")}</small>:null}</div></div>)}</div>:<p className="muted">{t("لم يحدد العرض الأمتعة المشمولة. لا نفترض وجود حقيبة مجانية.","Included baggage is not specified in this offer. Free baggage is not assumed.")}</p>}
 <FlightFareConditions summary={summary}/>
 {alternatives.length>0&&onSelect&&<><h3>{t("عروض أخرى لنفس الرحلة","Other fares for the same flight")}</h3><div className="fare-options">{alternatives.map((o,i)=><button type="button" className="fare-option" key={o.token} disabled={busy} onClick={()=>onSelect(o)}><Circle size={20} aria-hidden="true"/><div>{o.summary.fare?.family&&<bdi>{o.summary.fare.family}</bdi>}<p>{o.summary.refundable===true?t("قابل للاسترداد وفق الشروط","Refundable subject to terms"):o.summary.refundable===false?t("قيود الاسترداد","Refund restrictions"):t("الاسترداد غير محدد","Refund unspecified")}</p>{o.summary.baggage?.map((b,j)=><p key={j}>{bagLabel(b.type,t)} · {allowanceText(b,t)}</p>)??t("الأمتعة غير محددة","Baggage unspecified")}</div><strong>{format(o.summary.price)}</strong></button>)}</div></>}
 <p className="details-note"><Info size={20} aria-hidden="true"/><span>{t("يمكن اختيار المقاعد والحقائب الإضافية المتاحة وتعديلها بعد إدخال بيانات المسافرين وقبل الدفع. الأمتعة المشمولة في التذكرة لا يمكن حذفها من نفس السعر.","Available seats and additional bags can be selected or changed after traveller details and before payment. Included baggage cannot be removed from the same fare.")}</span></p><button className="primary full" disabled={busy} onClick={onContinue}>{t("المتابعة إلى بيانات المسافرين","Continue to traveller details")}{lang==="ar"?<ArrowLeft size={18}/>:<ArrowRight size={18}/>}</button></div>
}
