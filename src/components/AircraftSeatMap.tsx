"use client";
import type {CSSProperties} from "react";
import type {ExtrasView} from "@/server/booking/ancillaries";
import {usePreferences} from "./Preferences";
import {decimals} from "@/server/pricing/money";

type Option=ExtrasView["options"][number];
const designator=(o:Option)=>/^(\d{1,3})([A-Z])$/.exec(o.seatNumber??"");
export function AircraftSeatMap({options,allSeats,selected,occupied,disabled,onSelect}:{options:Option[];allSeats:Option[];selected?:Option;occupied:(o:Option)=>boolean;disabled:boolean;onSelect:(o:Option)=>void}){
 const {t,format,display}=usePreferences();
 const parsed=allSeats.flatMap(o=>{const m=designator(o);return m?[{row:m[1],column:m[2]}]:[]});
 const observed=[...new Set(parsed.map(p=>p.column))].sort();
 const columns=observed.every(c=>"ABCDEF".includes(c))?Array.from("ABCDEF"):observed;
 const rows=[...new Set(parsed.map(p=>p.row))].sort((a,b)=>Number(a)-Number(b));
 const split=Math.ceil(columns.length/2);
 const positions=[...columns.slice(0,split),null,...columns.slice(split)];
 const gridStyle={"--seat-grid":positions.map(c=>c===null?"18px":"minmax(0,1fr)").join(" "),"--seat-columns":columns.length} as CSSProperties;
 const choices=new Map<string,Option>();
 for(const o of options){if(o.seatNumber&&(!choices.has(o.seatNumber)||o.key===selected?.key))choices.set(o.seatNumber,o)}
 return <div className="aircraft-seat-map">
  <div className="seat-list" dir="ltr" role="group" aria-label={t("خريطة المقاعد","Seat map")} tabIndex={0}>
   <div className="aircraft-body" style={gridStyle}>
    <div className="aircraft-nose" aria-hidden="true"><div className="aircraft-windows"><i/><i/><i/><i/></div><div className="aircraft-cockpit-line"/></div>
    <div className="aircraft-cabin">
     <div className="aircraft-row aircraft-columns" aria-hidden="true">{positions.map((c,i)=><span key={i}>{c}</span>)}</div>
     {rows.map(row=><div className="aircraft-row" key={row}>{positions.map((c,i)=>{
      if(c===null)return <span className="aircraft-aisle" key={i}>{row}</span>;
      const o=choices.get(row+c);
      if(!o)return <span className="aircraft-seat-unknown" key={i} title={t("غير معروض","Not offered")} aria-hidden="true">–</span>;
      const active=o.key===selected?.key,unavailable=occupied(o),money=display(o.price);
      const amount=new Intl.NumberFormat("en",{minimumFractionDigits:decimals(money.currency),maximumFractionDigits:decimals(money.currency)}).format(money.amount);
      return <button type="button" className={"seat-choice"+(active?" chosen":"")+(unavailable?" seat-taken":"")} key={i} aria-pressed={active} aria-label={o.seatNumber+" · "+format(o.price)} title={o.name+" · "+format(o.price)} disabled={disabled||unavailable} onClick={()=>onSelect(o)}><b>{o.seatNumber}</b><small><span>{amount}</span><span>{money.currency}</span></small></button>
     })}</div>)}
    </div>
   </div>
  </div>
  <div className="aircraft-legend"><span><i className="legend-available"/>{t("متاح","Available")}</span><span><i className="legend-selected"/>{t("مختار","Selected")}</span><span><i className="legend-taken"/>{t("غير معروض / غير متاح","Not offered / unavailable")}</span></div>
  <p className="aircraft-note">{t("ترتيب توضيحي حسب أرقام المقاعد المعروضة من شركة الطيران.","Illustrative layout based on the seat numbers offered by the airline.")}</p>
 </div>
}
