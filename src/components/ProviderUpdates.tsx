"use client";
import {useState,useEffect} from "react";
import {Bell,Clock,AlertTriangle} from "lucide-react";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import type {ProviderUpdates,NoticeKind,PrivateCheckin} from "@/server/booking/provider-update-model";
import type {Segment} from "@/server/providers/nuitee/types";
const titles:Record<NoticeKind,[string,string]>={
 schedule_changed:["تغيير في جدول الرحلة","Flight schedule change"],provider_notification:["إشعار من شركة الطيران","Airline notification"],
 flight_compensation:["تحديث التعويض","Compensation update"],hotel_book_error:["تعذر تأكيد حجز الفندق لدى المزود","Hotel booking error"],
 hotel_amendment:["تعديل في حجز الفندق","Hotel booking amendment"],hotel_relocation:["إشعار بتغيير الفندق","Hotel relocation notice"],
 hotel_checkin:["تعليمات تسجيل الوصول","Check-in instructions"],hotel_compensation:["تحديث تعويض الفندق","Hotel compensation update"],hotel_confirmation_number:["تحديث مرجع الفندق","Hotel confirmation reference update"]
};
const notificationLabels:Record<string,[string,string]>={schedule_change:["تغيير الجدول","Schedule change"],flight_cancellation:["إلغاء مقطع من الرحلة","Flight segment cancellation"],price_change:["تحديث السعر","Price update"],ticket_time_limit:["المهلة الزمنية للإصدار","Ticketing deadline"],void:["إبطال مستند سفر","Travel document void"],name_change:["تعديل الاسم","Name change"],booking_modified:["تعديل الحجز","Booking modified"],unknown:["إشعار عام","General notification"]};
export function ProviderUpdatesPanel({updates,segments,bookingId,status,admin=false}:{updates?:ProviderUpdates;segments?:Segment[];bookingId:string;status:string;admin?:boolean}){
 const {t,lang}=usePreferences(),[details,setDetails]=useState<Omit<PrivateCheckin,"source">|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 useEffect(()=>{setDetails(null);setError(false)},[updates?.checkinUpdatedAt,status]);
 if(!updates)return null;
 const notices=(updates.notices??[]).filter(n=>admin||n.kind!=="hotel_book_error").slice(-10).reverse();
 if(!notices.length&&!updates.checkinAvailable&&!updates.compensations?.length)return null;
 async function show(){setBusy(true);setError(false);try{setDetails(await api("booking-checkin?id="+encodeURIComponent(bookingId)))}catch{setError(true)}finally{setBusy(false)}}
 const date=(v:string)=>new Date(v).toLocaleString(lang==="ar"?"ar-JO":"en-GB",{dateStyle:"medium",timeStyle:"short"});
 const dateTime=(v:string)=>v.replace("T"," ").slice(0,16); // keep provider-local wall clock, not the browser time zone
 return <section className="cancel-progress" aria-label={t("تحديثات الحجز","Booking updates")}>
  <div className="cancel-title"><Bell size={23}/><h3>{t("تحديثات الحجز","Booking updates")}</h3></div>
  <ol>{notices.map(n=><li key={n.key}>{n.review?<AlertTriangle size={20}/>:<Bell size={20}/>}<div><b>{titles[n.kind]?t(...titles[n.kind]):t("تحديث من مزود السفر","Travel provider update")}</b><small>{date(n.at)}</small>{n.notificationType&&<small>{t(...(notificationLabels[n.notificationType]??notificationLabels.unknown))}</small>}{n.review&&<small>{t("قد يتطلب متابعة الدعم","Support follow-up may be required")}</small>}</div></li>)}</ol>
  {segments?.length&&status==="CONFIRMED"&&notices.some(n=>n.kind==="schedule_changed"||n.kind==="provider_notification")&&<div><h4>{t("الجدول الحالي المسجل","Current recorded itinerary")}</h4>{segments.map((s,i)=><div key={i} className="cancel-amounts"><div><dt dir="ltr">{s.origin} → {s.destination} · {s.flight}</dt></div><div><dt>{t("المغادرة","Departure")}</dt><dd dir="ltr">{dateTime(s.departure)}</dd></div><div><dt>{t("الوصول","Arrival")}</dt><dd dir="ltr">{dateTime(s.arrival)}</dd></div></div>)}<small>{t("الأوقات كما أفاد بها المزود. تحقق من التفاصيل مع شركة الطيران عند السفر.","Times as reported by the provider. Confirm details with the airline before travel.")}</small></div>}
  {!!updates.compensations?.length&&<div><h4>{t("التعويضات التي أفاد بها المزود","Provider-reported compensation")}</h4>{updates.compensations.map(c=><dl className="cancel-amounts" key={c.id}><div><dt>{c.status==="completed"?t("أفاد المزود بإكمال التعويض","Provider reports compensation completed"):t("بانتظار تحويل بنكي","Pending bank transfer")}</dt><dd dir="ltr">{c.amount.amount} {c.amount.currency}</dd></div></dl>)}<small>{t("التعويض مستقل عن الاسترداد ولا يثبت وصول الأموال إلى حسابك.","Compensation is separate from cancellation refunds and does not prove receipt of funds.")}</small></div>}
  {!admin&&status==="CONFIRMED"&&updates.checkinAvailable&&<div><button className="secondary" disabled={busy} onClick={show}><Clock size={17}/>{t("عرض تعليمات تسجيل الوصول","View check-in instructions")}</button>{error&&<p role="alert">{t("تعذر تحميل التعليمات. حاول مجددًا.","Could not load instructions. Try again.")}</p>}{details&&<div className="cancel-amounts"><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}} dir="auto">{details.instructions}</p>{details.idRequired&&<p>{t("يلزم إحضار الهوية.","Bring identification.")}</p>}{details.arrivalTimeRequested&&<p>{t("يطلب الفندق معرفة وقت وصولك.","The property requests your arrival time.")}</p>}{details.hasCommunication&&<p>{t("يرجى التواصل مع الفندق قبل الوصول.","Please contact the property before arrival.")}</p>}{[details.email,details.phone,...details.additionalPhones].filter(Boolean).map((v,i)=><p key={i} dir="ltr" style={{overflowWrap:"anywhere"}}>{v}</p>)}</div>}</div>}
 </section>
}
