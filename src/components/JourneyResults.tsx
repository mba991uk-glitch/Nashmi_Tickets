"use client";
import {useState,useRef} from "react";
import {ArrowLeft,ArrowRight,Pencil,Luggage,Plane,SlidersHorizontal,X,Hotel,Ticket,CalendarDays,Sun,Moon,MapPin,BedDouble,UsersRound,Utensils} from "lucide-react";
import {HOTEL_PAGE_SIZE} from "@/shared/hotel";
import {HotelPhoto,HotelRating,StayDates} from "./HotelDetails";
import {flightCarriers,offerExpired} from "@/shared/flight";
import {allowanceText,bagLabel} from "./FlightDetails";
import {usePreferences} from "./Preferences";
import {cityDisplay,type AirportLocation} from "@/shared/destinations";
import type {SearchInput} from "@/server/providers/nuitee/validation";
import type {Offer,OfferSummary,Segment} from "@/server/providers/nuitee/types";

function legs(s:OfferSummary){
 const list=s.segments??[];
 const split=list.findIndex(seg=>seg.direction!==list[0].direction);
 return split>0?[list.slice(0,split),list.slice(split)]:list.length?[list]:[];
}
type AirportName=(code:string)=>string|undefined;
function dayText(value:string,lang:string,year=false){
 const d=new Date(value.slice(0,10)+"T12:00Z");
 return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(lang==="ar"?"ar":"en-GB",{calendar:"gregory",day:"numeric",month:"short",...(year?{year:"numeric"}:{}),numberingSystem:"latn",timeZone:"UTC"}).format(d):value.slice(0,10);
}
function RouteLine(){return <i className="jet-route-line" aria-hidden="true"><span/><Plane size={20} fill="currentColor"/><span/></i>}
function AirportPoint({code,name,time,date}:{code:string;name?:string;time?:string;date?:string}){
 return <div className="jet-airport"><b dir="ltr">{code}</b><span className="jet-airport-name" dir="auto">{name&&name!==code?name:""}</span>{time&&<strong dir="ltr">{time}</strong>}{date&&<small>{date}</small>}</div>
}
function Leg({list,label,airportName}:{list:Segment[];label:string;airportName:AirportName}){
 const {t,lang}=usePreferences(),a=list[0],z=list[list.length-1];
 const elapsed=(Date.parse(z.arrival)-Date.parse(a.departure))/60000;
 const duration=list.length===1?a.minutes:([a.departure,z.arrival].every(v=>/(?:Z|[+-]\d\d:\d\d)$/.test(v))&&elapsed>0?Math.round(elapsed):0);
 return <div className="jet-leg-block">
 <span className="jet-leg-label">{label}</span>
 <div className="jet-leg">
 <AirportPoint code={a.origin} name={airportName(a.origin)} time={a.departure.slice(11,16)} date={dayText(a.departure,lang)}/>
 <div className="jet-course"><small dir={duration>0?"ltr":"auto"}>{duration>0?Math.floor(duration/60)+"h "+duration%60+"m":t("مع توقف","Connecting")}</small><RouteLine/><small>{list.length===1&&!list[0].stopCount?t("مباشرة","Nonstop"):t("توقف","Stop")+": "+(list.slice(1).map(s=>s.origin).join(" · ")||String(list[0].stopCount??0))}</small></div>
 <AirportPoint code={z.destination} name={airportName(z.destination)} time={z.arrival.slice(11,16)} date={dayText(z.arrival,lang)}/>
 </div></div>
}

function Fare({item,select,best,more,airportName}:{item:Offer;select:(o:Offer)=>void;best:boolean;more:Offer[];airportName:AirportName}){
 const {format,t,lang}=usePreferences(),o=item.summary,flight=o.kind==="flights";
 return <article className={"jet-ticket"+(flight?" jet-flight-ticket":" jet-stay")}>
 {!flight&&<HotelPhoto summary={o}/>}
 <div className="jet-ticket-body">
 <header><span>{flight?<Plane size={18}/>:<Hotel size={18}/>}</span><h3 dir="auto">{o.title}</h3>
 {best&&<small>{t("الأرخص","Lowest price")}</small>}</header>
 {flight?legs(o).map((list,i)=><Leg key={i} list={list} label={i===0?t("الذهاب","Outbound"):t("العودة","Return")} airportName={airportName}/>):<><HotelRating summary={o}/>{(o.hotelAddress||o.hotelCity)&&<p className="hotel-result-location"><MapPin size={16}/><span dir="auto">{o.hotelAddress||o.hotelCity}</span></p>}<div className="hotel-result-room"><BedDouble size={19}/><strong dir="auto">{o.subtitle||t("عرض الإقامة","Stay offer")}</strong></div>{o.board&&<p className="hotel-result-board"><Utensils size={16}/><span dir="auto">{o.board}</span></p>}
 {o.fees?.filter(f=>f.included!==true).map((fee,i)=><small key={i}>{fee.included===false?t("رسوم إضافية في الفندق","Additional property fee"):t("رسوم لم يتأكد شمولها","Fee inclusion not confirmed")} {fee.amount} {fee.currency}</small>)}</>}
 {flight?<div className="jet-ticket-meta">{o.fare?.family&&<small dir="auto">{t("فئة السعر","Fare family")}: {o.fare.family}</small>}{o.segments?.some(s=>s.operatingCarrier&&s.operatingCarrier!==s.carrier)&&<small>{t("تشغيل","Operated by")}: <bdi>{[...new Set(o.segments.map(s=>s.operatingCarrier).filter(Boolean))].join(" · ")}</bdi></small>}{o.offerExpiresAt&&<small>{t("صالح حتى","Valid until")} <bdi>{new Date(o.offerExpiresAt).toLocaleTimeString(lang==="ar"?"ar":"en-GB",{hour:"2-digit",minute:"2-digit"})}</bdi></small>}
 {!!o.baggage?.length&&<div className="jet-bags"><Luggage size={14}/>{Array.from(new Set(o.baggage.map(b=>bagLabel(b.type,t)+" · "+allowanceText(b,t)))).join(" / ")}</div>}
 <small className="jet-policy"><Ticket size={15}/>{o.refundable===true?t("قابل للاسترداد وفق الشروط","Refundable subject to terms"):o.refundable===false?t("تطبق قيود الاسترداد","Refund restrictions apply"):t("راجع شروط السعر","Review fare conditions")}</small>
 </div>:<small className="jet-policy"><Ticket size={15}/>{o.refundable===true?t("قابل للاسترداد وفق الشروط","Refundable subject to terms"):o.refundable===false?t("تطبق قيود الاسترداد","Refund restrictions apply"):t("راجع شروط السعر","Review fare conditions")}</small>}
 </div>
 <div className="jet-ticket-foot"><div><small>{t("السعر الإجمالي","Total price")}</small><b>{format(o.price)}</b></div>
 <button className="primary" disabled={flight&&offerExpired(o.offerExpiresAt)} onClick={()=>select(item)}>{flight&&offerExpired(o.offerExpiresAt)?t("انتهت صلاحية العرض","Offer expired"):flight?t("عرض تفاصيل الرحلة","View flight details"):t("عرض الفندق والغرف","View hotel & rooms")}{flight&&(lang==="ar"?<ArrowLeft size={17} aria-hidden="true"/>:<ArrowRight size={17} aria-hidden="true"/>)}</button></div>
 {more.length>0&&<details className="jet-rooms"><summary>{t("بقية عروض الفندق","Other room offers")} ({more.length})</summary>
 {more.map(option=><div key={option.token}>
 <strong dir="auto">{option.summary.subtitle}</strong><p>{option.summary.board} · {option.summary.refundable===true?t("قابل للاسترداد وفق الشروط","Refundable subject to terms"):option.summary.refundable===false?t("تطبق قيود الاسترداد","Refund restrictions apply"):t("راجع الشروط","Review terms")}</p>
 {option.summary.fees?.filter(f=>f.included!==true).map((fee,i)=><small key={i}>{fee.included===false?t("رسوم إضافية في الفندق","Additional property fee"):t("رسوم لم يتأكد شمولها","Fee inclusion not confirmed")} {fee.amount} {fee.currency}</small>)}
 <div><b>{format(option.summary.price)}</b><button className="secondary" onClick={()=>select(option)}>{t("اختيار العرض","Select offer")}</button></div>
 </div>)}</details>}
 </article>
}
export function JourneyResults({offers,flight,route,input,knownAirports,edit,select,hotelPage,pageBusy,onPage}:{hotelPage?:{offset:number;hasMore:boolean;propertiesChecked:number};pageBusy?:boolean;onPage?:(offset:number)=>void;offers:Offer[];flight:boolean;route:string;input:SearchInput;knownAirports:Record<string,AirportLocation>;edit:()=>void;select:(o:Offer)=>void}){
 const {format,t,lang,settings}=usePreferences(),dialog=useRef<HTMLDialogElement>(null);
 const airportName:AirportName=code=>{const a=knownAirports[code];return a?cityDisplay(a.city||a.name,lang):settings.destinations.find(d=>d.code===code)?.[lang]};
 const flightInput=input.kind==="flights"?input:null;
 const [airline,setAirline]=useState(""),[maxDuration,setMaxDuration]=useState(0);const airlines=[...new Set(offers.flatMap(o=>flightCarriers(o.summary)))].sort();
 const [fast,setFast]=useState(false),[direct,setDirect]=useState(false),[flex,setFlex]=useState(false);
 const [hotelSort,setHotelSort]=useState<"price"|"rating">("price"),[stars,setStars]=useState(0),[rating,setRating]=useState(0),[amenity,setAmenity]=useState(""),[meal,setMeal]=useState("");
 const amenities=Array.from(new Set([...(amenity?[amenity]:[]),...offers.flatMap(o=>o.summary.hotelAmenities??[])])).sort().slice(0,40);
 const meals=Array.from(new Set([...(meal?[meal]:[]),...offers.map(o=>o.summary.board).filter((x):x is string=>!!x)])).sort().slice(0,30);
 const [cap,setCap]=useState(100),[depart,setDepart]=useState(-1),[arrive,setArrive]=useState(-1);
 const prices=offers.map(o=>o.summary.price.amount),lo=prices.length?Math.min(...prices):0,hi=prices.length?Math.max(...prices):0;
 const limit=cap===100?hi:lo+(hi-lo)*cap/100;
 const period=(time:string|undefined)=>Math.floor(Number(time?.slice(11,13))/6);
 const sorted=offers.filter(({summary:s})=>{
  const first=legs(s)[0];
  return (!flight||(!airline||flightCarriers(s).includes(airline))&&(!maxDuration||s.minutes!==undefined&&s.minutes>0&&s.minutes<=maxDuration))&&(flight||(!stars||(s.stars??0)>=stars)&&(!rating||(s.rating??0)>=rating)&&(!amenity||s.hotelAmenities?.includes(amenity))&&(!meal||s.board===meal))&&s.price.amount<=limit&&(!flex||s.refundable===true)&&(!direct||s.stops===0)&&
    (depart<0||period(first?.[0]?.departure)===depart)&&(arrive<0||period(first?.at(-1)?.arrival)===arrive);
 }).sort(({summary:a},{summary:b})=>flight&&fast?(a.minutes??Infinity)-(b.minutes??Infinity):!flight&&hotelSort==="rating"?(b.rating??0)-(a.rating??0)||a.price.amount-b.price.amount:a.price.amount-b.price.amount);
 // Group by supplier property ID only, retaining the exact token for each room rate.
 const groups=new Map<string,Offer[]>();
 for(const o of sorted){
  const key=flight||!o.summary.hotelId?o.token:o.summary.hotelId;
  const group=groups.get(key);
  if(group)group.push(o);else groups.set(key,[o]);
 }
 function reset(){setAirline("");setMaxDuration(0);setDirect(false);setFlex(false);setCap(100);setDepart(-1);setArrive(-1);setFast(false);setStars(0);setRating(0);setAmenity("");setMeal("");setHotelSort("price")}
 const controls=<><button aria-pressed={flight?!fast:hotelSort==="price"} onClick={()=>{setFast(false);setHotelSort("price")}}>{t("الأرخص","Cheapest")}</button>
 {!flight&&<button aria-pressed={hotelSort==="rating"} onClick={()=>setHotelSort("rating")}>{t("الأعلى تقييمًا","Top rated")}</button>}{flight&&<><button aria-pressed={fast} onClick={()=>setFast(true)}>{t("الأسرع","Fastest")}</button><button aria-pressed={direct} onClick={()=>setDirect(!direct)}>{t("مباشرة فقط","Direct only")}</button></>}
 <button aria-pressed={flex} onClick={()=>setFlex(!flex)}>{t("قابلة للاسترداد","Refundable")}</button></>;
 return <section className={"jet-results"+(flight?" jet-flight-results":" jet-hotel-results")}>
 <div className="jet-results-inner">
 {flight&&flightInput?<div className="jet-flight-heading">
 <div className="jet-results-hero"><div className="jet-results-hero-copy"><h1>{t("نتائج الرحلات","Flight results")}</h1>
 <div className="jet-tools"><button onClick={edit}><Pencil size={17} aria-hidden="true"/>{t("تعديل البحث","Edit search")}</button>
 <button onClick={()=>dialog.current?.showModal()}><SlidersHorizontal size={17} aria-hidden="true"/>{t("تصفية","Filter")}</button></div></div></div>
 <div className="jet-trip-summary"><div className="jet-trip-route"><AirportPoint code={flightInput.origin} name={airportName(flightInput.origin)}/><div className="jet-course"><RouteLine/></div><AirportPoint code={flightInput.destination} name={airportName(flightInput.destination)}/></div>
 <div className="jet-trip-meta"><span><CalendarDays size={15} aria-hidden="true"/><span>{dayText(flightInput.date,lang,!flightInput.returnDate||flightInput.returnDate.slice(0,4)!==flightInput.date.slice(0,4))}{flightInput.returnDate&&<> – {dayText(flightInput.returnDate,lang,true)}</>}</span></span><span className="jet-result-count">{sorted.length} {t("من","of")} {offers.length} {t("عرض","offers")}</span></div></div>
 </div>:<div className="jet-hotel-heading">
 <div className="jet-results-hero"><div className="jet-results-hero-copy"><h1>{t("نتائج الفنادق","Hotel results")}</h1><div className="jet-tools"><button onClick={edit}><Pencil size={17}/>{t("تعديل البحث","Edit search")}</button><button onClick={()=>dialog.current?.showModal()}><SlidersHorizontal size={17}/>{t("تصفية","Filter")}</button></div></div></div>
 <div className="jet-trip-summary"><h2 className="hotel-destination"><MapPin size={22}/><span dir="auto">{route}</span></h2>{input.kind==="hotels"&&<><StayDates start={input.date} end={input.checkout}/><div className="hotel-stay-occupancy"><span><BedDouble size={17}/>{input.rooms} {t("غرفة","rooms")}</span><span><UsersRound size={17}/>{input.adults+input.childrenAges.length} {t("نزيل","guests")}</span></div></>}<div className="jet-trip-meta"><span>{groups.size} {t("فندق","hotels")}</span><span className="jet-result-count">{sorted.length} {t("من","of")} {offers.length} {t("عرض","offers")}</span></div></div>
 </div>}
 <div className="jet-chips">{controls}</div>
 {sorted.length?<div className="jet-grid">{Array.from(groups.values()).map(([o,...more],i)=><Fare item={o} more={more} select={select} best={i===0&&(flight?!fast:hotelSort==="price")} airportName={airportName} key={o.token}/>)}</div>:
 <div className="empty"><h3>{t("لم نجد عروضًا مطابقة","No matching offers")}</h3><button className="primary" onClick={offers.length?reset:edit}>{offers.length?t("مسح الفلاتر","Reset filters"):t("تعديل البحث","Edit search")}</button></div>}
 {!flight&&hotelPage&&<div className="hotel-pagination"><p>{t("نتائج الدفعة الحالية","Current search batch")} · {hotelPage.propertiesChecked} {t("منشأة تم فحصها","properties checked")}</p><div><button className="secondary" disabled={pageBusy||hotelPage.offset===0} onClick={()=>onPage?.(hotelPage.offset-HOTEL_PAGE_SIZE)}>{t("الصفحة السابقة","Previous batch")}</button><span dir="ltr">{hotelPage.offset/HOTEL_PAGE_SIZE+1}</span><button className="secondary" disabled={pageBusy||!hotelPage.hasMore} onClick={()=>onPage?.(hotelPage.offset+HOTEL_PAGE_SIZE)}>{pageBusy?t("جارٍ البحث…","Searching…"):t("المزيد من الفنادق","More hotels")}</button></div></div>}
 </div>
 <dialog ref={dialog} className="jet-filter" aria-label={t("تصفية النتائج","Filter results")}>
 <div className="jet-tools"><button onClick={reset}>{t("إعادة ضبط","Reset")}</button><h2>{t("تصفية النتائج","Filter results")}</h2><button aria-label={t("إغلاق","Close")} onClick={()=>dialog.current?.close()}><X size={20}/></button></div>
 {hi>lo&&<label>{t("الحد الأعلى للسعر","Maximum price")} <b>{format({...offers[0].summary.price,amount:limit})}</b><input type="range" min="0" max="100" value={cap} onChange={e=>setCap(+e.target.value)}/></label>}
 {flight&&<div className="hotel-filter-fields"><label>{t("شركة الطيران","Airline")}<select value={airline} onChange={e=>setAirline(e.target.value)}><option value="">{t("الكل","Any")}</option>{airlines.map(a=><option key={a}>{a}</option>)}</select></label><label>{t("أقصى مدة إجمالية","Maximum total duration")}<select value={maxDuration} onChange={e=>setMaxDuration(+e.target.value)}>{[0,360,720,1440,2880].map(n=><option value={n} key={n}>{n?n/60+" "+t("ساعة","h"):t("الكل","Any")}</option>)}</select></label></div>}{flight&&[depart,arrive].map((current,i)=><fieldset key={i}><legend><CalendarDays size={16}/> {i?t("وصول الذهاب","Outbound arrival"):t("إقلاع الذهاب","Outbound departure")}</legend>
 {[-1,0,1,2,3].map(v=><button key={v} aria-pressed={v===current} onClick={()=>i?setArrive(v):setDepart(v)}>{v===-1?t("أي وقت","Any time"):<>{v===0||v===3?<Moon size={14}/>:<Sun size={14}/>} <bdi dir="ltr">{String(v*6).padStart(2,"0")}:00 – {String(v*6+5).padStart(2,"0")}:59</bdi></>}</button>)}</fieldset>)}
 {!flight&&<div className="hotel-filter-fields"><label>{t("عدد النجوم الأدنى","Minimum stars")}<select value={stars} onChange={e=>setStars(+e.target.value)}>{[0,1,2,3,4,5].map(n=><option key={n} value={n}>{n?n+" ★":t("الكل","Any")}</option>)}</select></label><label>{t("تقييم النزلاء الأدنى","Minimum guest rating")}<select value={rating} onChange={e=>setRating(+e.target.value)}>{[0,6,7,8,9].map(n=><option key={n} value={n}>{n?n+" / 10":t("الكل","Any")}</option>)}</select></label>{amenities.length>0&&<label>{t("مرافق الفندق","Property amenities")}<select value={amenity} onChange={e=>setAmenity(e.target.value)}><option value="">{t("الكل","Any")}</option>{amenities.map(a=><option key={a}>{a}</option>)}</select></label>}{meals.length>0&&<label>{t("الوجبات","Meal plan")}<select value={meal} onChange={e=>setMeal(e.target.value)}><option value="">{t("الكل","Any")}</option>{meals.map(a=><option key={a}>{a}</option>)}</select></label>}</div>}
 <div className="jet-chips">{controls}</div>
 <button className="primary full" onClick={()=>dialog.current?.close()}>{t("عرض النتائج","Show results")} ({sorted.length})</button>
 </dialog></section>
}
