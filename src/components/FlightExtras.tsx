"use client";
import {useRef,useState} from "react";
import {Armchair,Luggage,Plus,Minus,CheckCircle2,ArrowLeft,ArrowRight,Plane,UserRound,Ticket,Info} from "lucide-react";
import {AircraftSeatMap} from "./AircraftSeatMap";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import {errorLabel} from "@/translations";
import {bagLabel} from "./FlightDetails";
import type {ExtrasView,Selection} from "@/server/booking/ancillaries";
import type {BookingView} from "./Checkout";
export type ExtrasPayload={booking:BookingView;extras:ExtrasView;paymentReady:false};
type Option=ExtrasView["options"][number];
const signature=(a:Selection[])=>a.map(x=>[x.key,x.passengerIndex,x.quantity].join(":")).sort().join(",");
const eligible=(o:Option,type:number)=>o.passengerType==="ALL"||o.passengerType===["ADT","CHD","INF"][type];
export function FlightExtras({initial,initialDraft,onDraftChange,onBusyChange,onUpdated,onContinue}:{initial:ExtrasPayload;initialDraft?:Selection[];onDraftChange?:(s:Selection[])=>void;onBusyChange?:(busy:boolean)=>void;onUpdated:(p:ExtrasPayload)=>void;onContinue:(b:BookingView)=>void}){
 const {t,format,lang}=usePreferences(),[current,setCurrent]=useState(initial),[draft,setDraft]=useState(initialDraft??initial.extras.selected),[error,setError]=useState(""),[busy,setBusy]=useState(false),[blocked,setBlocked]=useState(false);
 const [activeSegments,setActiveSegments]=useState<Record<number,string>>({});
 const lock=useRef(false),state=current.extras,dirty=signature(draft)!==signature(state.selected),expired=!!state.expiresAt&&Date.now()>=state.expiresAt,disabled=busy||blocked||expired;
 const qty=(key:string,index:number)=>draft.find(x=>x.key===key&&x.passengerIndex===index)?.quantity??0;
 function saveDraft(next:Selection[]){setDraft(next);onDraftChange?.(next)}
 function change(key:string,passengerIndex:number,quantity:number){saveDraft([...draft.filter(x=>x.key!==key||x.passengerIndex!==passengerIndex),...(quantity>0?[{key,passengerIndex,quantity}]:[])])}
 function chooseSeat(option:Option,passengerIndex:number){
  if(disabled)return;
  const chosen=qty(option.key,passengerIndex)>0;
  if(!chosen&&occupied(option,passengerIndex))return;
  const next=draft.filter(s=>{const o=state.options.find(x=>x.key===s.key);return !(s.passengerIndex===passengerIndex&&o?.category==="seat"&&o.segmentKey===option.segmentKey)});
  saveDraft(chosen?next:[...next,{key:option.key,passengerIndex,quantity:1}]);
 }
 function occupied(option:Option,index:number){return draft.some(s=>{const o=state.options.find(x=>x.key===s.key);return s.passengerIndex!==index&&o?.category==="seat"&&o.segmentKey===option.segmentKey&&o.seatNumber===option.seatNumber})}
 async function execute(confirm:boolean){
  if(lock.current||blocked||(confirm&&dirty))return;lock.current=true;setBusy(true);onBusyChange?.(true);setError("");
  try{const r=await api(confirm?"flight-extras-confirm":"flight-extras-update",{bookingId:current.booking.id,version:state.version,...(!confirm?{selected:draft}:{})});if(confirm)onContinue(r.booking);else{setCurrent(r);saveDraft(r.extras.selected);onUpdated(r)}}catch(e){const code=(e as Error).message;setError(code);if(["EXTRAS_UNCERTAIN","EXTRAS_CHANGED","OFFER_UNAVAILABLE"].includes(code))setBlocked(true)}finally{setBusy(false);onBusyChange?.(false);lock.current=false}
 }
 const available=state.options.filter(o=>state.passengerTypes.some(type=>eligible(o,type))),seats=available.filter(o=>o.category==="seat"),bags=available.filter(o=>o.category!=="seat");
 const segments=current.booking.summary.segments??[];
 const route=(key?:string)=>{const segment=segments.find(s=>s.segmentKey===key);return segment?segment.origin+" → "+segment.destination:undefined};
 const traveller=(type:number,i:number)=>t("المسافر","Traveller")+" "+(i+1)+" · "+(type===0?t("بالغ","Adult"):type===1?t("طفل","Child"):t("رضيع","Infant"));
 const count=(category:"seat"|"baggage")=>draft.filter(s=>(state.options.find(o=>o.key===s.key)?.category??"baggage")===category).reduce((sum,s)=>sum+s.quantity,0);
 return <div className="flight-extras flight-addons-content">
  <div className="addons-intro"><Info size={19}/><p>{t("اختياراتك اختيارية. اختر المقعد والأمتعة حسب كل مسافر ومقطع رحلة، أو تابع دون إضافات.","Extras are optional. Choose seats and bags for each traveller and flight segment, or continue without extras.")}</p></div>
  {seats.length>0&&<section className="addons-panel" aria-label={t("اختيار المقاعد","Seat selection")}>
   <header className="addons-section-heading"><span className="addons-icon"><Armchair size={23}/></span><div><h3>{t("اختيار المقاعد","Seat selection")}</h3><small>{t("اختر مقعدًا واحدًا لكل مسافر في كل مقطع","One seat per traveller per flight segment")}</small></div><span className="addons-count">{count("seat")}</span></header>
   {state.passengerTypes.map((type,i)=>{const options=seats.filter(o=>eligible(o,type)),keys=[...new Set(options.map(o=>o.segmentKey).filter((key):key is string=>!!key))];if(!keys.length)return null;
    const activeKey=keys.includes(activeSegments[i])?activeSegments[i]:keys[0];
    return <div className="addons-traveller seat-traveller" key={i}><h4><UserRound size={17}/>{traveller(type,i)}</h4>
    <div className="seat-route-tabs" role="group" aria-label={t("مقطع الرحلة","Flight segment")}>{keys.map((key,j)=><button type="button" key={key} aria-pressed={activeKey===key} onClick={()=>setActiveSegments(old=>({...old,[i]:key}))}><Plane size={15}/><bdi>{route(key)??t("مقطع الرحلة","Flight segment")+" "+(j+1)}</bdi></button>)}</div>
    {keys.map(key=>{
    const segmentSeats=options.filter(o=>o.segmentKey===key),selection=segmentSeats.find(o=>qty(o.key,i)>0);
    return <div className="seat-segment" key={key} hidden={activeKey!==key}>
     <AircraftSeatMap options={segmentSeats} allSeats={seats.filter(o=>o.segmentKey===key)} selected={selection} occupied={o=>occupied(o,i)} disabled={disabled} onSelect={o=>chooseSeat(o,i)}/>
     {selection&&<div className="seat-selected"><span><CheckCircle2 size={16}/> <bdi>{selection.seatNumber} · {format(selection.price)}</bdi></span><button type="button" disabled={disabled} onClick={()=>chooseSeat(selection,i)}>{t("إزالة","Remove")}</button></div>}
    </div>
   })}</div>})}
  </section>}
  {bags.length>0&&<section className="addons-panel" aria-label={t("الأمتعة الإضافية","Additional baggage")}>
   <header className="addons-section-heading"><span className="addons-icon"><Luggage size={23}/></span><div><h3>{t("الأمتعة الإضافية","Additional baggage")}</h3><small>{t("أضف الأوزان المناسبة لرحلتك","Add the luggage allowance you need")}</small></div><span className="addons-count">{count("baggage")}</span></header>
   {state.passengerTypes.map((type,i)=>{const options=bags.filter(o=>eligible(o,type));return options.length>0&&<div className="addons-traveller extras-passenger" key={i}><h4><UserRound size={17}/>{traveller(type,i)}</h4>{options.map(o=>{
    const selected=qty(o.key,i);
    return <div className="bag-option" key={o.key}><div><b>{bagLabel(o.bagType,t)} {o.weight?`· ${o.weight} ${t("كغ","kg")}`:""}</b>{o.name&&<small>{o.name}</small>}{route(o.segmentKey)&&<small dir="ltr">{route(o.segmentKey)}</small>}{o.segmentKey&&!route(o.segmentKey)&&<small>{t("لمقطع محدد بحسب العرض","For a specified flight segment")}</small>}<strong>{format(o.price)}</strong></div><div className="bag-stepper"><button type="button" disabled={disabled||selected===0} aria-label={t("إزالة حقيبة","Remove bag")} onClick={()=>change(o.key,i,selected-1)}><Minus size={18}/></button><span aria-live="polite">{selected}</span><button type="button" disabled={disabled||selected>=o.maxQuantity} aria-label={t("إضافة حقيبة","Add bag")} onClick={()=>change(o.key,i,selected+1)}><Plus size={18}/></button></div></div>
   })}</div>})}
  </section>}
  {!available.length&&<div className="no-bag-options"><Ticket size={27}/><div><b>{t("لا توجد خدمات إضافية متاحة لهذا العرض","No extras are available for this fare")}</b><p>{t("يمكنك متابعة الدفع بالخدمات المشمولة في التذكرة.","Continue with the services included in your ticket.")}</p></div></div>}
  {expired&&<p className="warning">{t("انتهت صلاحية خيارات الإضافة؛ يمكنك المتابعة بالاختيارات المثبتة فقط.","Additional options have expired; only saved choices can be used.")}</p>}
  {dirty&&<p className="warning">{t("لم تُثبّت تعديلات الخدمات. حدّث السعر للحصول على المبلغ النهائي.","Your extras changes are not saved. Update the price to get the final total.")}</p>}
  {error&&<p className="error" role="alert">{errorLabel(lang,error)}</p>}
  <div className="addons-checkout"><div className="extras-total"><span>{t("الإجمالي المثبت","Confirmed total")}</span><strong>{format(current.booking.price)}</strong></div>
   {dirty&&<div className="extras-actions"><button type="button" className="secondary" disabled={busy||blocked} onClick={()=>saveDraft(state.selected)}>{t("التراجع عن التعديلات","Discard changes")}</button><button type="button" className="primary" disabled={disabled} onClick={()=>execute(false)}>{busy?t("جارٍ التحديث…","Updating…"):t("تحديث السعر","Update price")}</button></div>}
   {!dirty&&state.selected.length>0&&<p className="saved-bags"><CheckCircle2 size={18}/>{t("تم تثبيت الخدمات المختارة والسعر النهائي.","Your selections and final total have been saved.")}</p>}
   <button type="button" className="primary full" disabled={busy||blocked||dirty} onClick={()=>execute(true)}>{busy?t("جارٍ التحقق…","Checking…"):t("المتابعة إلى الدفع","Continue to payment")}{lang==="ar"?<ArrowLeft size={18}/>:<ArrowRight size={18}/>}</button>
  </div>
 </div>
}
