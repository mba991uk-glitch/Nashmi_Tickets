"use client";
import {usePreferences} from "./Preferences";
import {useEffect,useMemo,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,CalendarDays,X} from "lucide-react";
import {dateBounds,monthGrid,moveMonth,nightsBetween,selectRange,type DateMode} from "@/shared/calendar";

export function CalendarFields({start,end,min,onChange,hasEnd,hotel,route,description}:{start:string;end:string;min:string;onChange:(start:string,end:string)=>void;hasEnd:boolean;hotel:boolean;route:string;description:string}){
 const {t,lang}=usePreferences();
 const [mode,setMode]=useState<DateMode|null>(null),[month,setMonth]=useState(start.slice(0,7));
 const closeRef=useRef<HTMLButtonElement>(null),lastTrigger=useRef<HTMLElement|null>(null);
 const startLabel=hotel?t("تاريخ الوصول","Check-in"):t("تاريخ الذهاب","Departure date"),endLabel=hotel?t("تاريخ المغادرة","Check-out"):t("تاريخ العودة","Return date");
 const {minDate,maxDate}=dateBounds(min,start,end,mode,hasEnd,hotel);
 const {offset,dates}=useMemo(()=>monthGrid(month),[month]);
 const first=new Date(month+"-01T12:00Z");
 const duration=Math.max(0,nightsBetween(start,end));
 function dateText(d:string){return new Intl.DateTimeFormat(lang==="ar"?"ar-EG":"en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC",numberingSystem:"latn"}).format(new Date(d+"T12:00Z"))}
 function open(m:DateMode){lastTrigger.current=document.activeElement as HTMLElement;setMode(m);setMonth((m==="start"?start:end).slice(0,7))}
 function close(){setMode(null);lastTrigger.current?.focus()}
 useEffect(()=>{
  if(!mode)return;
  const old=document.body.style.overflow;document.body.style.overflow="hidden";closeRef.current?.focus();
  const esc=(e:KeyboardEvent)=>{
   if(e.key==="Escape"){close();return}
   if(e.key==="Tab"){const list=Array.from(document.querySelectorAll<HTMLButtonElement>(".nt-calendar-dialog button:not(:disabled)"));if(!list.length)return;const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}
  };
  document.addEventListener("keydown",esc);
  return()=>{document.body.style.overflow=old;document.removeEventListener("keydown",esc)};
 },[!!mode]);
 function select(day:string){
  if(!mode||day<minDate||day>maxDate)return;
  const range=selectRange(start,end,mode,day,hasEnd,hotel);
  onChange(range.start,range.end);
  if(mode==="start"&&hasEnd){setMode("end");setMonth(range.end.slice(0,7))}
  else close();
 }
 return <>
  <div className={"nt-dates"+(!hasEnd?" single":"")}>
   <div className="nt-field"><label className="nt-field-label"><CalendarDays size={16} aria-hidden="true"/>{startLabel}</label><button className="nt-date-trigger" type="button" onClick={()=>open("start")}><span><b>{dateText(start)}</b></span><CalendarDays size={21}/></button></div>
   {hasEnd&&<div className="nt-field"><label className="nt-field-label"><CalendarDays size={16} aria-hidden="true"/>{endLabel}</label><button className="nt-date-trigger" type="button" onClick={()=>open("end")}><span><b>{dateText(end)}</b><small>{duration} {hotel?t("ليالٍ","nights"):t("أيام","days")}</small></span><CalendarDays size={21}/></button></div>}
  </div>
  {mode&&<div className="nt-calendar-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section className="nt-calendar-dialog" role="dialog" aria-modal="true" aria-labelledby="calendar-title">
   <div className="nt-calendar-header"><div><h2 id="calendar-title">{t("اختر","Choose")} {mode==="start"?startLabel:endLabel}</h2><p>{route} · {description}</p></div><button ref={closeRef} type="button" className="nt-icon-button" aria-label={t("إغلاق","Close")} onClick={close}><X size={24}/></button></div>
   {hasEnd&&<div className="nt-calendar-range">{(["start","end"] as const).map(m=><button type="button" key={m} className={mode===m?"active":""} onClick={()=>{setMode(m);setMonth((m==="start"?start:end).slice(0,7))}}><small>{m==="start"?startLabel:endLabel}</small><b>{dateText(m==="start"?start:end)}</b></button>)}</div>}
   <div className="nt-calendar-nav"><button type="button" disabled={month<=minDate.slice(0,7)} onClick={()=>setMonth(m=>moveMonth(m,-1))}><ChevronRight className="nt-prev" size={18}/>{t("الشهر السابق","Previous")}</button><button type="button" disabled={month>=maxDate.slice(0,7)} onClick={()=>setMonth(m=>moveMonth(m,1))}>{t("الشهر التالي","Next")}<ChevronLeft className="nt-next" size={18}/></button></div>
   <h3 className="nt-calendar-month">{new Intl.DateTimeFormat(lang==="ar"?"ar-EG":"en",{month:"long",year:"numeric",timeZone:"UTC",numberingSystem:"latn"}).format(first)}</h3>
   <div className="nt-calendar-days">{(lang==="ar"?["ن","ث","ر","خ","ج","س","ح"]:["Mo","Tu","We","Th","Fr","Sa","Su"]).map(d=><span className="nt-week" key={d}>{d}</span>)}{Array.from({length:offset},(_,i)=><span key={"blank"+i}/>)}{dates.map((d,i)=>{const selected=d===start||hasEnd&&d===end,inRange=hasEnd&&d>start&&d<end;return <button key={d} data-date={d} type="button" disabled={d<minDate||d>maxDate} className={[selected?"selected":"",inRange?"in-range":""].join(" ")} onClick={()=>select(d)} aria-label={dateText(d)} aria-pressed={selected}><b>{i+1}</b></button>})}</div>
  </section></div>}
 </>
}
