"use client";
import {useState,useRef,useEffect} from "react";
import {Headset,UsersRound,Plane,Luggage,Armchair,RefreshCw,CalendarDays,Ticket} from "lucide-react";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import {errorLabel} from "@/translations";
import {requestLabels,requestStatusLabels,type RequestCategory,type ServiceRequestView} from "@/shared/booking-center";
import type {BookingView} from "./Checkout";
import {allowanceText,bagLabel} from "./FlightDetails";
import {PAYMENT_SDK_URL,PAYMENT_SDK_INTEGRITY,PAYMENT_SDK_CROSS_ORIGIN} from "./payment-sdk";
declare global{interface Window{LiteAPIPayment?:new(config:Record<string,unknown>)=>{handlePayment:()=>unknown}}}
let sdkPromise:Promise<void>|undefined;
function loadSDK(){if(window.LiteAPIPayment)return Promise.resolve();return sdkPromise??=new Promise<void>((resolve,reject)=>{const el=document.createElement("script");el.src=PAYMENT_SDK_URL;el.integrity=PAYMENT_SDK_INTEGRITY;el.crossOrigin=PAYMENT_SDK_CROSS_ORIGIN;el.onload=()=>resolve();el.onerror=()=>{sdkPromise=undefined;reject(new Error("PAYMENT_UNAVAILABLE"))};document.head.appendChild(el)})}

type Detail={requests:ServiceRequestView[];travellers:{firstName:string;lastName:string}[];categories:RequestCategory[]};
export function BookingService({booking:b}:{booking:BookingView}){
 const {t,lang}=usePreferences(),[open,setOpen]=useState(false),[data,setData]=useState<Detail|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[category,setCategory]=useState<RequestCategory>("help"),[message,setMessage]=useState(""),[sent,setSent]=useState(false);
 const pending=useRef<{id:string;category:RequestCategory;message:string}|null>(null),lock=useRef(false),decisionPending=useRef<{id:string;requestId:string;decision:string}|null>(null);
 async function decide(r:ServiceRequestView,decision:"approve-pay"|"reject"){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  if(!decisionPending.current||decisionPending.current.id!==r.id||decisionPending.current.decision!==decision)decisionPending.current={id:r.id,requestId:crypto.randomUUID(),decision};
  try{let updated=await api<ServiceRequestView>("booking-service-decision",{id:r.id,version:r.version,requestId:decisionPending.current.requestId,decision});decisionPending.current=null;
   if(decision==="approve-pay"&&updated.paymentSession){await loadSDK();if(!window.LiteAPIPayment)throw new Error("PAYMENT_UNAVAILABLE");const sdk=new window.LiteAPIPayment({publicKey:updated.paymentSession.publicKey,appearance:{theme:"flat"},options:{business:{name:"Nashmi Tickets"}},targetElement:"#service-payment-"+updated.id,submitButton:{text:t("ادفع الآن","Pay now")},secretKey:updated.paymentSession.secretKey,returnUrl:location.href});await sdk.handlePayment();
    updated=await api<ServiceRequestView>("booking-service-decision",{id:updated.id,version:updated.version,requestId:crypto.randomUUID(),decision:"confirm-paid"});}
   setData(old=>old?{...old,requests:old.requests.map(x=>x.id===updated.id?updated:x)}:old)}
  catch(e){setError((e as Error).message)}finally{lock.current=false;setBusy(false)}
 }
 const date=(v:string)=>new Date(v).toLocaleString(lang==="ar"?"ar-JO":"en-GB",{dateStyle:"medium",timeStyle:"short"});
 async function load(){setBusy(true);setError("");try{const detail=await api<Detail>("booking-service?id="+encodeURIComponent(b.id));setData(detail);setCategory(current=>detail.categories.includes(current)?current:detail.categories[0]??"help")}catch(e){setError((e as Error).message);setData(null)}finally{setBusy(false)}}
 function toggle(){setOpen(v=>!v);if(!open)void load()}
 useEffect(()=>{if(open)void load()},[b.status,b.paymentStatus,b.ticketStatus]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(lock.current||!data?.categories.includes(category))return;lock.current=true;setBusy(true);setError("");setSent(false);
  const text=message.trim();if(!pending.current||pending.current.category!==category||pending.current.message!==text)pending.current={id:crypto.randomUUID(),category,message:text};
  try{const r=await api<ServiceRequestView>("booking-service",{bookingId:b.id,...pending.current});setData(old=>old?{...old,requests:[r,...old.requests.filter(x=>x.id!==r.id)]}:old);setMessage("");pending.current=null;setSent(true)}
  catch(e){setError((e as Error).message)}
  finally{lock.current=false;setBusy(false)}
 }
 const flight=b.kind==="flights",s=b.summary;
 return <section className="nt-booking-service">
  <button type="button" className="secondary full" aria-expanded={open} onClick={toggle} disabled={busy}><Headset size={20}/>{open?t("إغلاق إدارة الحجز","Close booking management"):t("إدارة الحجز وخدمة العملاء","Manage booking & support")}</button>
  {open&&<div className="nt-service-body">
   {flight&&s.segments?.length?<div className="nt-service-section"><h3><Plane size={19}/>{t("تفاصيل الرحلة المسجلة","Recorded flight itinerary")}</h3>{s.segments.map((seg,i)=><div className="nt-itinerary-row" key={i}><bdi>{seg.origin} → {seg.destination} · {seg.flight}</bdi><small dir="ltr">{seg.departure.replace("T"," ").slice(0,16)} – {seg.arrival.replace("T"," ").slice(0,16)}</small></div>)}</div>:null}
   {flight&&<div className="nt-service-section"><h3><Luggage size={19}/>{t("الأمتعة والمقاعد المسجلة","Recorded bags & seats")}</h3>{s.baggage?.length?s.baggage.map((bag,i)=><p key={i}>{bagLabel(bag.type,t)} · {allowanceText(bag,t)}{bag.passengerType&&<> · <bdi>{bag.passengerType}</bdi></>}{bag.segmentKeys?.length&&<> · <bdi>{s.segments?.filter(seg=>bag.segmentKeys?.includes(seg.segmentKey??"")).map(seg=>seg.origin+"–"+seg.destination).join(", ")||t("مقاطع محددة","Specified segments")}</bdi></>}</p>):<p>{t("الأمتعة المشمولة غير محددة في بيانات الحجز.","Included baggage is not specified in the booking data.")}</p>}{s.addedBaggage?.map((extra,i)=><p key={"b"+i}>{t("أمتعة إضافية","Added baggage")}: <bdi>{extra.name} × {extra.quantity}</bdi></p>)}{s.addedSeats?.map((extra,i)=><p key={"s"+i}><Armchair size={15}/> <bdi>{extra.name} × {extra.quantity}</bdi></p>)}<p>{t("طلبات الأمتعة والمقاعد بعد الإصدار تُراجع مع المزود؛ لا يتم شراؤها أو خصم مبلغ هنا.","Post-ticket baggage and seat requests are reviewed with the provider; no purchase or charge is made here.")}</p></div>}
   {flight&&<div className="nt-service-section"><h3><Ticket size={19}/>{t("التذكرة","Ticket")}</h3><p>{b.ticketStatus==="TICKETED"?t("أكد المزود إصدار التذكرة. يمكنك طلب نسخة من فريق الدعم.","The provider confirmed ticket issuance. You can request a copy from support."):t("لم يؤكد المزود إصدار التذكرة.","Ticket issuance has not been confirmed.")}</p></div>}
   {!flight&&<div className="nt-service-section"><h3><CalendarDays size={19}/>{t("بيانات الإقامة","Stay details")}</h3><p><bdi>{s.date} – {s.endDate??"—"}</bdi></p>{s.hotelAddress&&<p dir="auto">{s.hotelAddress}</p>}{s.board&&<p dir="auto">{s.board}</p>}</div>}
   {busy&&!data&&<p role="status">{t("جارٍ تحميل الطلبات…","Loading requests…")}</p>}
   {error&&<p className="error" role="alert">{errorLabel(lang,error)}</p>}
   {!data&&!busy&&<button type="button" className="secondary" onClick={load}>{t("إعادة المحاولة","Retry")}</button>}
   {data&&<>
    <div className="nt-service-section"><h3><UsersRound size={19}/>{flight?t("المسافرون","Travellers"):t("النزلاء","Guests")}</h3>{data.travellers.length?<ul>{data.travellers.map((p,i)=><li key={i}><bdi>{p.firstName} {p.lastName}</bdi></li>)}</ul>:<p>{t("الأسماء غير متوفرة في سجل الحجز.","Names are unavailable in the booking record.")}</p>}</div>
    <form className="nt-service-section" onSubmit={submit}><h3><Headset size={19}/>{t("طلب خدمة جديد","New service request")}</h3><label className="form-field">{t("نوع الطلب","Request type")}<select value={category} onChange={e=>{setCategory(e.target.value as RequestCategory);setSent(false)}}>{data.categories.map(c=><option key={c} value={c}>{t(...requestLabels[c])}</option>)}</select></label><label className="form-field">{t("تفاصيل الطلب","Request details")}<textarea value={message} minLength={10} maxLength={1200} required rows={4} onChange={e=>{setMessage(e.target.value);setSent(false)}}/></label><small>{t("لا تكتب أرقام البطاقات أو كلمات المرور أو أرقام جوازات السفر. نتواصل مع المزود نيابة عنك، ولا يُنفذ أي تغيير ولا يُخصم مبلغ قبل موافقتك على السعر ودفعك داخل الموقع.","Do not include card numbers, passwords or passport numbers. We contact the provider for you; no change is made and nothing is charged before you approve the price and pay inside the site.")}</small><button className="primary full" disabled={busy||message.trim().length<10}>{t("إرسال الطلب","Submit request")}</button>{sent&&<p role="status">{t("تم تسجيل طلبك. تابع الرد والحالة أدناه.","Your request has been recorded. Follow the response and status below.")}</p>}</form>
    <div className="nt-service-section"><div className="nt-service-heading"><h3>{t("طلباتي","My service requests")}</h3><button type="button" className="secondary" disabled={busy} onClick={load}><RefreshCw size={17}/>{t("تحديث","Refresh")}</button></div>{data.requests.length===50&&<small>{t("يعرض أحدث 50 طلبًا لهذا الحجز، بما فيها الطلبات المفتوحة.","Shows up to 50 requests for this booking, prioritizing open requests.")}</small>}{!data.requests.length&&<p>{t("لا توجد طلبات لهذا الحجز.","No service requests for this booking.")}</p>}{data.requests.map(r=><article key={r.id} className="nt-service-request"><div className="nt-service-heading"><b>{t(...requestLabels[r.category])}</b><span className="nt-service-status">{t(...requestStatusLabels[r.status])}</span></div><small dir="ltr">#{r.id.slice(0,8).toUpperCase()} · {date(r.createdAt)}</small><p dir="auto">{r.message}</p>
     {r.status==="AT_CUSTOMER"&&r.quote&&<div className="nt-service-response"><b>{t("سعر تنفيذ طلبك","Price to complete your request")}: <bdi>{(r.quote.amountMinor/100).toFixed(2)} {r.quote.currency}</bdi></b>{r.quote.expiresAt&&<small>{t("صالح حتى","Valid until")} {date(r.quote.expiresAt)}</small>}<p>{t("لن يتم تنفيذ أي تغيير قبل موافقتك ودفعك داخل الموقع.","No change will be made before you approve and pay inside the site.")}</p><span className="nt-service-heading"><button type="button" className="primary" disabled={busy} onClick={()=>decide(r,"approve-pay")}>{t("موافقة ودفع","Approve and pay")}</button><button type="button" className="secondary" disabled={busy} onClick={()=>decide(r,"reject")}>{t("رفض السعر","Reject price")}</button></span><div className="payment-target" id={"service-payment-"+r.id}/></div>}
     {r.status==="PAID_EXECUTE"&&<p role="status">{t("تم استلام دفعتك، وجارٍ تنفيذ طلبك مع المزود.","Your payment was received and your request is being executed with the provider.")}</p>}
     {r.status==="CLOSED"&&<p role="status">{r.paymentStatus==="paid"?t("اكتمل تنفيذ طلبك وأُرسل تأكيد الخدمة إلى بريدك.","Your service request is complete and a confirmation has been sent to your email."):t("أُغلق طلب الخدمة.","Your service request has been closed.")}</p>}
     {r.status==="REJECTED"&&<p role="status">{t("تعذر تنفيذ هذا الطلب أو رفضت السعر. تواصل معنا من طلب جديد إذا أردت المتابعة.","This request could not be completed, or you rejected the price. Contact us with a new request to continue.")}</p>}
     {r.history.map((h,i)=><div key={i} className="nt-service-response"><b>{t(...requestStatusLabels[h.status])}</b> · <small>{date(h.at)}</small><p dir="auto">{h.message}</p></div>)}</article>)}</div>
   </>}
  </div>}
 </section>
}
