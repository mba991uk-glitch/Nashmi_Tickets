"use client";
import {useState,useRef,useEffect,type FormEvent} from "react";
import {JourneyResults} from "./JourneyResults";
import {Plane,Hotel,Compass,Search,ArrowLeftRight,ArrowUpRight,ChevronDown,X,Plus,Minus,Ticket,UsersRound,Armchair,BedDouble} from "lucide-react";
import {usePreferences} from "./Preferences";
import {CalendarFields} from "./Calendar";
import {hotelOccupancies} from "@/shared/hotel";
import {nationalityOptions} from "@/shared/checkout";
import {addDays} from "@/shared/calendar";
import {api} from "./api";
import {errorLabel,pageLabel} from "@/translations";
import type {Offer} from "@/server/providers/nuitee/types";

import type {SearchInput} from "@/server/providers/nuitee/validation";
import {Checkout} from "./Checkout";
import {AirportPicker,CountryPicker,CityPicker} from "./LocationPicker";
import {airportChoice,cityDisplay,type AirportLocation} from "@/shared/destinations";
const kinds=[["flights",Plane],["hotels",Hotel],["adventures",Compass]] as const;
type Kind=typeof kinds[number][0];
const nextDay=(n:number)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const cabinOptions=["ECONOMY","PREMIUM_ECONOMY","BUSINESS","FIRST"] as const;
type Cabin=typeof cabinOptions[number];
export function SearchExperience({initial="flights",home=false}:{initial?:Kind;home?:boolean}){
 const {lang,t,currency,settings}=usePreferences();
 const [kind,setKind]=useState<Kind>(initial),[origin,setOrigin]=useState("AMM"),[destination,setDestination]=useState("IST"),[knownAirports,setKnownAirports]=useState<Record<string,AirportLocation>>({}),[roundTrip,setRoundTrip]=useState(true),[date,setDate]=useState(nextDay(14)),[end,setEnd]=useState(nextDay(initial==="hotels"?17:21)),[adults,setAdults]=useState(1),[children,setChildren]=useState(0),[infants,setInfants]=useState(0),[cabin,setCabin]=useState<Cabin>("ECONOMY"),[city,setCity]=useState("Istanbul"),[country,setCountry]=useState("TR"),[rooms,setRooms]=useState(1),[ages,setAges]=useState<number[]>([]);
 const [formReady,setFormReady]=useState(false);useEffect(()=>setFormReady(true),[]);
 const [hotelName,setHotelName]=useState(""),[nationality,setNationality]=useState("JO"),[childRooms,setChildRooms]=useState<number[]>([]),[hotelPage,setHotelPage]=useState<{offset:number;hasMore:boolean;propertiesChecked:number}|undefined>();
 const [offers,setOffers]=useState<Offer[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState<Offer|null>(null),[lastInput,setLastInput]=useState<SearchInput|null>(null),[travelersOpen,setTravelersOpen]=useState(false);const travelersRef=useRef<HTMLDivElement>(null);
 const cabinNames=[t("الاقتصادية","Economy"),t("اقتصادية مميزة","Premium economy"),t("الأعمال","Business"),t("الأولى","First")];
 const flight=kind==="flights",hotel=kind==="hotels";
 const common={currency,language:lang,date,adults};
 const query:SearchInput=flight?{...common,kind:"flights",origin,destination,returnDate:roundTrip?end:undefined,children,infants,cabin}:hotel?{...common,kind:"hotels",city,country,checkout:end,rooms,childrenAges:ages,childRooms:ages.map((_,i)=>Math.min(rooms,childRooms[i]??1)),nationality,hotelName:hotelName.trim()||undefined}:{...common,kind:"adventures",city};
 useEffect(()=>{if(!travelersOpen)return;const click=(e:PointerEvent)=>{if(!travelersRef.current?.contains(e.target as Node))setTravelersOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setTravelersOpen(false)};document.addEventListener("pointerdown",click);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",click);document.removeEventListener("keydown",key)}},[travelersOpen]);
 function changeKind(k:Kind){if(busy||k===kind)return;setKind(k);setOffers(null);setSelected(null);setError("");setTravelersOpen(false);setEnd(addDays(date,k==="hotels"?3:7));}
 async function submit(e:FormEvent){e.preventDefault();setError("");if(hotel&&(!country||!city)){setError("SELECT_CITY");return;}if(flight&&origin===destination){setError("SAME_AIRPORT");return;}setSelected(null);setTravelersOpen(false);setBusy(true);setOffers(null);try{const r=await api("search",query);setOffers(r.offers);setHotelPage(r.hotelPage);setLastInput(query);window.scrollTo({top:0})}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function changeHotelPage(offset:number){if(busy||lastInput?.kind!=="hotels")return;const next={...lastInput,offset};setBusy(true);setError("");setSelected(null);try{const r=await api("search",next);setOffers(r.offers);setHotelPage(r.hotelPage);setLastInput(next);window.scrollTo({top:0})}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const count=adults+(flight?children+infants:ages.length);
 const airportName=(code:string)=>knownAirports[code]?airportChoice(knownAirports[code],lang).label:settings.destinations.find(d=>d.code===code)?.[lang]??code;
 const route=flight?airportName(origin)+" – "+airportName(destination):cityDisplay(city,lang);
 if(offers!==null&&lastInput)return <>
 <JourneyResults hotelPage={hotelPage} pageBusy={busy} onPage={changeHotelPage} offers={offers} flight={flight} input={lastInput} knownAirports={knownAirports} route={flight?origin+" → "+destination:cityDisplay(city,lang)} edit={()=>{if(!busy){setOffers(null);window.scrollTo({top:0})}}} select={o=>{if(!busy)setSelected(o)}}/>
 {error&&<p className="container error" role="alert">{errorLabel(lang,error)}</p>}
 {selected&&<Checkout key={selected.token} offer={selected} search={lastInput} offers={offers} onSelect={setSelected} onClose={()=>setSelected(null)}/>}</>;
 return <><section className="jet-sky" data-kind={kind}><div className="jet-intro">
 <h1>{flight?t("إلى أين نسافر؟","Where to next?"):hotel?t("أين تودّ الإقامة؟","Where will you stay?"):t("اكتشف وجهة جديدة","Explore somewhere new")}</h1>
 <p>{flight?t("قارن الرحلات واختر ما يناسبك.","Compare flights and find your fare."):hotel?t("اختر المدينة وتواريخ إقامتك.","Choose your city and dates."):t("المغامرات والأنشطة","Experiences and activities")}</p></div></section>
 <div className="search-wrap jet-search"><div className="search-card nt-search-card" data-kind={kind}><div className="service-tabs">{kinds.map(([key,Icon])=><button key={key} type="button" disabled={busy} aria-pressed={key===kind} className={key===kind?"tab active":"tab"} onClick={()=>changeKind(key)}><Icon size={24}/>{pageLabel(lang,key)}</button>)}</div>
 {!settings[kind]?<div className="unavailable-panel"><Compass size={35}/><div><h3>{pageLabel(lang,kind)}</h3><p>{t("هذه الخدمة غير متاحة للحجز حاليًا.","This service is currently unavailable for booking.")}</p></div></div>:<form onSubmit={submit} className="nt-search-form"><fieldset disabled={busy||hotel&&!formReady} className="jet-fields">
 {flight&&<div className="nt-trip-types"><button type="button" className={roundTrip?"current":""} onClick={()=>{setRoundTrip(true);if(end<date)setEnd(addDays(date,7))}}>{t("ذهاب وعودة","Round trip")}</button><button type="button" className={!roundTrip?"current":""} onClick={()=>setRoundTrip(false)}>{t("ذهاب فقط","One way")}</button></div>}
 <div className={"nt-route"+(flight?" flight-route":"")}>{flight?<><AirportPicker label={t("من","From")} value={origin} known={knownAirports[origin]} onChange={(code,a)=>{setOrigin(code);if(a)setKnownAirports(old=>({...old,[code]:a}))}}/><button className="swap" type="button" aria-label={t("تبديل المطارات","Swap airports")} onClick={()=>{setOrigin(destination);setDestination(origin)}}><ArrowLeftRight size={22}/></button><AirportPicker label={t("إلى","To")} value={destination} known={knownAirports[destination]} onChange={(code,a)=>{setDestination(code);if(a)setKnownAirports(old=>({...old,[code]:a}))}}/></>:<><CountryPicker value={country} onChange={c=>{if(c!==country){setCountry(c);setCity("");setOffers(null);setSelected(null);setError("")}}}/><CityPicker country={country} value={city} onChange={c=>{setCity(c);setError("")}}/></>}</div>
 {hotel&&<div className="hotel-search-options"><label className="nt-field"><span className="nt-field-label">{t("اسم الفندق (اختياري)","Hotel name (optional)")}</span><input value={hotelName} maxLength={100} onChange={e=>setHotelName(e.target.value)} placeholder={t("مثال: هيلتون","e.g. Hilton")}/></label><label className="nt-field"><span className="nt-field-label">{t("جنسية النزيل","Guest nationality")}</span><select value={nationality} onChange={e=>setNationality(e.target.value)}>{formReady?nationalityOptions(lang).map(n=><option key={n.code} value={n.code}>{n.label}</option>):<option value="JO">{t("الأردن","Jordan")}</option>}</select></label></div>}
 <div className="nt-search-perforation" aria-hidden="true"/>
 <CalendarFields start={date} end={end} min={nextDay(0)} onChange={(d,e)=>{setDate(d);setEnd(e)}} hasEnd={hotel||roundTrip} hotel={hotel} route={route} description={flight?((roundTrip?t("ذهاب وعودة","Round trip"):t("ذهاب فقط","One way"))+" · "+cabinNames[cabinOptions.indexOf(cabin)]):t("الإقامة","Stay")}/>
 <div className="nt-party-row"><div className="nt-field nt-travelers" ref={travelersRef}><label className="nt-field-label"><UsersRound size={16} aria-hidden="true"/>{hotel?t("عدد النزلاء","Guests"):t("عدد المسافرين","Travellers")}</label><button type="button" className="nt-select-button" aria-expanded={travelersOpen} onClick={()=>setTravelersOpen(!travelersOpen)}><span>{count===1?(hotel?t("نزيل واحد","1 guest"):t("مسافر واحد","1 traveller")):count+" "+t(hotel?"نزلاء":"مسافرين",hotel?"guests":"travellers")}</span><ChevronDown size={16}/></button>
 {travelersOpen&&<div className="nt-traveler-pop"><div className="nt-pop-heading"><strong>{t("المسافرون","Travellers")}</strong><button type="button" onClick={()=>setTravelersOpen(false)} aria-label={t("إغلاق","Close")}><X size={20}/></button></div>
 <Counter label={t("البالغون","Adults")} hint={t("12 سنة فأكثر","12+ years")} value={adults} min={hotel?rooms:Math.max(1,infants)} max={flight?Math.min(6,9-children-infants):6} onChange={setAdults}/>
 <Counter label={t("الأطفال","Children")} hint={hotel?t("الأعمار 0–17","Ages 0–17"):t("الأعمار 2–11","Ages 2–11")} value={flight?children:ages.length} min={0} max={flight?Math.min(4,9-adults-infants):4} onChange={n=>flight?setChildren(n):setAges(Array.from({length:n},(_,i)=>ages[i]??5))}/>
 {flight?<Counter label={t("الرضع","Infants")} hint={t("أقل من سنتين","Under 2 years")} value={infants} min={0} max={Math.min(4,adults,9-adults-children)} onChange={setInfants}/>:ages.map((a,i)=><label className="nt-child-age" key={i}>{t("عمر الطفل","Child age")} {i+1}<select value={a} onChange={e=>setAges(old=>old.map((v,j)=>j===i?+e.target.value:v))}>{Array.from({length:18},(_,n)=><option key={n}>{n}</option>)}</select>{rooms>1&&<select aria-label={t("غرفة الطفل","Child room")+" "+(i+1)} value={Math.min(rooms,childRooms[i]??1)} onChange={e=>setChildRooms(old=>Array.from({length:ages.length},(_,j)=>j===i?+e.target.value:old[j]??1))}>{Array.from({length:rooms},(_,j)=><option key={j} value={j+1}>{t("غرفة","Room")} {j+1}</option>)}</select>}</label>)}
 <button type="button" className="primary nt-done" onClick={()=>setTravelersOpen(false)}>{t("تم","Done")}</button></div>}</div>
 <div className="nt-field"><label className="nt-field-label" htmlFor="nt-cabin">{flight?<Armchair size={16} aria-hidden="true"/>:<BedDouble size={16} aria-hidden="true"/>}{flight?t("الدرجة","Cabin class"):t("عدد الغرف","Rooms")}</label><div className="nt-select-wrap"><select id="nt-cabin" value={flight?cabin:rooms} onChange={e=>flight?setCabin(e.target.value as Cabin):setRooms(+e.target.value)}>{flight?cabinOptions.map((x,i)=><option value={x} key={x}>{cabinNames[i]}</option>):[1,2,3].filter(n=>n<=adults).map(n=><option key={n} value={n}>{n===1?t("غرفة واحدة","1 room"):n===2?t("غرفتان","2 rooms"):t("٣ غرف","3 rooms")}</option>)}</select><ChevronDown size={16}/></div></div></div>
 {hotel&&rooms>1&&<div className="hotel-occupancy-summary">{hotelOccupancies({adults,rooms,childrenAges:ages,childRooms:ages.map((_,i)=>Math.min(rooms,childRooms[i]??1))}).map((o,i)=><span key={i}>{t("غرفة","Room")} {i+1}: {o.adults} {t("بالغ","adults")}{o.children.length>0&&<> · {o.children.length} {t("طفل","children")}</>}</span>)}</div>}
 <button className="search-button nt-search-button" disabled={busy}><Search size={24}/>{busy?t("جارٍ البحث…","Searching…"):flight?t("ابحث عن الرحلات","Search flights"):t("ابحث عن الفنادق","Search hotels")}</button>{error&&<div className="error" role="alert">{errorLabel(lang,error)}</div>}</fieldset></form>}</div>

 </div>
 {busy?<section className="container loading" role="status"><div className="spinner"/><p>{t("نجلب الأسعار والتوفر الحالي…","Checking availability…")}</p></section>:
 <section className="jet-more">
 <div className={home?"jet-services":"jet-booking-only"}>
 <a href="/my-bookings" className={home?"jet-service-card":"jet-banner"} data-service={home?"bookings":undefined}><span className={home?"jet-service-icon":undefined} aria-hidden="true"><Ticket size={home?22:24}/></span><div><h2>{t("حجوزاتي","My bookings")}</h2><p>{t("راجع تفاصيل رحلتك وحالة الدفع","Check your itinerary and payment status")}</p></div><ArrowUpRight size={home?17:24}/></a>
 {home&&kinds.map(([key,Icon],i)=><button type="button" key={key} className="jet-service-card" data-service={key} onClick={()=>{changeKind(key);window.scrollTo({top:0,behavior:"smooth"})}}><span className="jet-service-icon" aria-hidden="true"><Icon size={22}/></span><div><b>{pageLabel(lang,key)}</b><p>{i===0?t("قارن الأسعار والمواعيد","Compare fares and times"):i===1?t("استكشف خيارات الإقامة","Find your stay"):settings.adventures?t("اكتشف أنشطة جديدة","Find experiences"):t("قريبًا","Coming soon")}</p></div><ArrowUpRight size={17}/></button>)}
 </div>
 <p className="jet-note">{t("يمكنك تغيير عملة العرض من أعلى الصفحة. راجع السعر النهائي وشروط الحجز قبل الدفع.","Change the display currency above. Review the final price and terms before payment.")}</p>
 </section>}</>
}
function Counter({label,hint,value,min,max,onChange}:{label:string;hint:string;value:number;min:number;max:number;onChange:(n:number)=>void}){return <div className="nt-counter"><div><b>{label}</b><small>{hint}</small></div><div><button type="button" disabled={value<=min} onClick={()=>onChange(value-1)} aria-label={label+" −"}><Minus size={17}/></button><strong>{value}</strong><button type="button" disabled={value>=max} onClick={()=>onChange(value+1)} aria-label={label+" +"}><Plus size={17}/></button></div></div>}

