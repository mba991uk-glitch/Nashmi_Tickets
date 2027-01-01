"use client";
import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent} from "react";
import {ChevronDown,Globe,MapPin,Plane,Search,X,LoaderCircle,AlertCircle} from "lucide-react";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import {airportChoice,cityChoice,countryChoice,countryDisplay,cityDisplay,filterChoices,type AirportLocation,type CountryLocation,type LocationChoice} from "@/shared/destinations";
type Props={
 label:string;placeholder:string;searchPlaceholder:string;selected:LocationChoice|null;onChange:(choice:LocationChoice)=>void;
 load:(query:string)=>Promise<LocationChoice[]>;initial?:LocationChoice[];minQuery?:number;remote?:boolean;variant?:"airport"|"country"|"city";hint?:string;disabled?:boolean;scope?:string
};
function Picker({label,placeholder,searchPlaceholder,selected,onChange,load,initial=[],minQuery=0,remote=false,variant="city",hint,disabled,scope}:Props){
 const {t}=usePreferences();const id=useId(),root=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null),[open,setOpen]=useState(false),[query,setQuery]=useState(""),[choices,setChoices]=useState<LocationChoice[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(false),[active,setActive]=useState(-1),[retry,setRetry]=useState(0),[visibleLimit,setVisibleLimit]=useState(70),[viewport,setViewport]=useState<{height:number;top:number}|null>(null);
 const ref=useRef(load);ref.current=load;const ready=query.trim().length>=minQuery;const limit=variant==="country"?Math.max(250,visibleLimit):visibleLimit;const matching=useMemo(()=>remote?(ready?choices:initial):filterChoices(choices,query,limit+1),[remote,ready,choices,initial,query,limit]);const visible=remote?matching:matching.slice(0,limit);const hasMore=!remote&&matching.length>limit;
 const Icon=variant==="airport"?Plane:variant==="country"?Globe:MapPin;
 function close(focus=false){setOpen(false);setQuery("");setActive(-1);setChoices([]);setError(false);if(focus)trigger.current?.focus()}
 useEffect(()=>{if(!open)return;input.current?.focus();const handle=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node)){setOpen(false);setQuery("");setActive(-1);setChoices([]);setError(false)}};document.addEventListener("pointerdown",handle);return()=>document.removeEventListener("pointerdown",handle)},[open]);
 useEffect(()=>{setOpen(false);setChoices([]);setQuery("");setError(false)},[scope]);
 useEffect(()=>{if(!open)return;const vv=window.visualViewport;const update=()=>setViewport({height:vv?.height??window.innerHeight,top:vv?.offsetTop??0});update();vv?.addEventListener("resize",update);vv?.addEventListener("scroll",update);return()=>{vv?.removeEventListener("resize",update);vv?.removeEventListener("scroll",update)}},[open]);
 useEffect(()=>{
  if(!open)return;let alive=true;setActive(-1);setError(false);
  if(remote&&!ready){setChoices([]);setLoading(false);return}
  setLoading(true);setChoices([]);
  const timer=setTimeout(()=>{ref.current(remote?query.trim():"").then(v=>{if(alive){setChoices(v);setLoading(false)}}).catch(()=>{if(alive){setError(true);setLoading(false)}})},remote?300:0);
  return()=>{alive=false;clearTimeout(timer)}
 },[open,remote,remote?query:"",ready,retry,scope]);
 useEffect(()=>{setActive(-1);setVisibleLimit(70)},[query,open]);
 useEffect(()=>{if(active>=0)document.getElementById(id+"-opt-"+active)?.scrollIntoView({block:"nearest"})},[active,id]);
 function select(c:LocationChoice){onChange(c);close(true)}
 function keys(e:KeyboardEvent<HTMLInputElement>){if(e.key==="Escape"){e.preventDefault();close(true)}else if(e.key==="ArrowDown"){e.preventDefault();setActive(i=>visible.length?Math.min(i+1,visible.length-1):-1)}else if(e.key==="ArrowUp"){e.preventDefault();setActive(i=>visible.length?Math.max(i-1,0):-1)}else if(e.key==="Enter"){e.preventDefault();if(active>=0&&visible[active])select(visible[active]);else if(visible.length===1&&!loading)select(visible[0])}}
 return <div ref={root} className={"field location-field airport location-"+variant}>
 <label id={id+"-label"}>{label}</label>
 <button ref={trigger} type="button" className="airport-trigger location-trigger" disabled={disabled} aria-labelledby={id+"-label "+id+"-value"} aria-expanded={open} aria-haspopup="listbox" onClick={()=>{if(open)close();else{setOpen(true);setChoices([]);setQuery("");setActive(-1)}}}><Icon size={20}/><span><b id={id+"-value"} dir="auto">{selected?.label??placeholder}</b>{selected?.tag?<small dir="ltr">{selected.tag}</small>:selected?.subtitle&&<small dir="auto">{selected.subtitle}</small>}</span><ChevronDown size={16}/></button>
 {open&&<div className="airport-popup location-popup" style={viewport?({"--location-available":viewport.height+"px","--location-top":viewport.top+12+"px"} as CSSProperties):undefined}><div className="location-popup-title"><strong>{label}</strong><button type="button" className="location-close" onClick={()=>close(true)} aria-label={t("إغلاق","Close")}><X size={20}/></button></div><div className="location-input-wrap"><Search size={18}/><input ref={input} role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls={id+"-options"} aria-activedescendant={active>=0?id+"-opt-"+active:undefined} aria-label={searchPlaceholder} placeholder={searchPlaceholder} autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={remote?60:100} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={keys} dir="auto"/>{query&&<button type="button" className="location-clear" onClick={()=>{setQuery("");input.current?.focus()}} aria-label={t("مسح البحث","Clear search")}><X size={16}/></button>}</div>
 {remote&&!ready&&<div className="location-hint">{hint??t("اكتب حرفين على الأقل للبحث عالميًا","Type at least two characters to search worldwide")}</div>}
 {loading&&<div role="status" className="location-status"><LoaderCircle className="location-spin" size={18}/>{t("جارٍ تحميل النتائج…","Loading results…")}</div>}
 {!loading&&error&&<div role="alert" className="location-status location-error"><AlertCircle size={18}/><span>{t("تعذر تحميل الوجهات. حاول مجددًا.","Could not load destinations. Try again.")}</span><button type="button" className="location-retry" onClick={()=>setRetry(x=>x+1)}>{t("إعادة المحاولة","Retry")}</button></div>}
 {!loading&&!error&&<div role="listbox" id={id+"-options"} aria-labelledby={id+"-label"} className="location-options">
 {remote&&!ready&&visible.length>0&&<div className="location-caption">{t("وجهات مقترحة","Suggested destinations")}</div>}
 {visible.map((c,i)=><div id={id+"-opt-"+i} key={c.value} role="option" aria-selected={selected?.value===c.value} className={"location-option"+(active===i?" focused":"")} onMouseDown={e=>e.preventDefault()} onClick={()=>select(c)}><span className="location-option-icon"><Icon size={17}/></span><span className="location-option-copy"><b dir="auto">{c.label}</b>{c.subtitle&&<small dir="auto">{c.subtitle}</small>}</span>{c.tag&&<span className="location-code" dir="ltr">{c.tag}</span>}</div>)}
 {hasMore&&<button type="button" className="location-more" onClick={()=>setVisibleLimit(v=>v+70)}>{t("عرض المزيد من المدن","Show more cities")}</button>}{!visible.length&&ready&&<div className="location-status">{t("لا توجد نتائج مطابقة. جرّب اسمًا أو كتابة مختلفة.","No matching results. Try a different name or spelling.")}</div>}
 </div>}{hasMore&&!query&&<div className="location-hint">{t("اكتب اسم الوجهة للوصول إلى بقية النتائج","Enter a name to find the remaining destinations")}</div>}
 </div>}
 </div>
}
type Entry<T>={until:number;promise:Promise<T>};
let countryCache:Entry<CountryLocation[]>|undefined;
const cityCache=new Map<string,Entry<string[]>>();
function loadCountries(){if(countryCache&&countryCache.until>Date.now())return countryCache.promise;const promise=api<{countries:CountryLocation[]}>("countries").then(r=>r.countries).catch(e=>{countryCache=undefined;throw e});countryCache={until:Date.now()+60*60_000,promise};return promise}
function loadCities(code:string){const c=cityCache.get(code);if(c&&c.until>Date.now())return c.promise;if(c)cityCache.delete(code);while(cityCache.size>=8){const key=cityCache.keys().next().value;if(key===undefined)break;cityCache.delete(key)}const promise=api<{cities:string[]}>("cities?country="+encodeURIComponent(code)).then(r=>r.cities).catch(e=>{cityCache.delete(code);throw e});cityCache.set(code,{until:Date.now()+60*60_000,promise});return promise}
export function AirportPicker({label,value,known,onChange}:{label:string;value:string;known?:AirportLocation;onChange:(code:string,airport?:AirportLocation)=>void}){
 const {lang,t,settings}=usePreferences(),suggested=settings.destinations.map(d=>({value:d.code,label:lang==="ar"?d.ar:d.en,tag:d.code,subtitle:lang==="ar"?d.en:undefined,searchText:d.ar+" "+d.en+" "+d.code})),selected=known?airportChoice(known,lang):suggested.find(c=>c.value===value)??{value,label:value,tag:value};
 const airportMap=useRef(new Map<string,AirportLocation>());
 const load=async(q:string)=>{const r=await api<{airports:AirportLocation[]}>("airports?q="+encodeURIComponent(q));return r.airports.map(a=>{airportMap.current.set(a.code,a);return airportChoice(a,lang)})};
 return <Picker label={label} placeholder={t("اختر مدينة أو مطارًا","Choose a city or airport")} searchPlaceholder={t("ابحث عن أي مدينة أو مطار","Search any city or airport")} selected={selected} onChange={c=>onChange(c.value,airportMap.current.get(c.value))} initial={suggested} load={load} remote minQuery={2} variant="airport" hint={t("اكتب اسم المدينة بالعربية أو الإنجليزية، أو رمز المطار مثل NRT.","Enter a city in Arabic or English, or an airport code like NRT.")} scope={lang}/>
}
export function CountryPicker({value,onChange}:{value:string;onChange:(c:string)=>void}){
 const {t,lang}=usePreferences();return <Picker label={t("الدولة","Country")} placeholder={t("اختر دولة","Choose country")} searchPlaceholder={t("ابحث عن دولة في العالم","Search any country")} selected={value?{value,label:countryDisplay(value,lang),subtitle:value}:null} onChange={c=>onChange(c.value)} load={async()=>{const r=await loadCountries();const collator=new Intl.Collator(lang);return r.map(c=>countryChoice(c,lang)).sort((a,b)=>collator.compare(a.label,b.label))}} variant="country" scope={lang}/>
}
export function CityPicker({country,value,onChange}:{country:string;value:string;onChange:(c:string)=>void}){
 const {t,lang}=usePreferences();return <Picker label={t("المدينة","City")} placeholder={t("اختر المدينة","Choose a city")} searchPlaceholder={t("ابحث عن مدينة أو منطقة","Search a city or area")} selected={value?cityChoice(value,lang):null} onChange={c=>onChange(c.value)} load={async()=>{const names=await loadCities(country);const collator=new Intl.Collator(lang);return names.map(c=>cityChoice(c,lang)).sort((a,b)=>collator.compare(a.label,b.label))}} disabled={!country} scope={country+":"+lang}/>
}
