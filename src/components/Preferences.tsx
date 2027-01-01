"use client";
import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {currencies,convert,type Money,type Currency} from "@/server/pricing/money";
import {type Lang,tr} from "@/translations";
import {api} from "./api";
import {defaultDestinations,type SiteSettings} from "@/server/admin/settings-schema";
type PublicSettings=Omit<SiteSettings,"markup">;
const fallback:PublicSettings={flights:true,hotels:true,adventures:false,currencies:[...currencies],defaultCurrency:"JOD",defaultLanguage:"ar",company:"Nashmi Tickets",supportEmail:"",phone:"",address:"",pages:{},destinations:defaultDestinations};
type Theme="light"|"dark";
type Pref={theme:Theme;setTheme:(v:Theme)=>void;settings:PublicSettings;lang:Lang;currency:Currency;setLang:(l:Lang)=>void;setCurrency:(c:Currency)=>void;rates:Record<string,number>;format:(m:Money)=>string;display:(m:Money)=>Money;t:(a:string,b:string)=>string};
const C=createContext<Pref|null>(null);
export function usePreferences(){const p=useContext(C);if(!p)throw new Error("Preferences missing");return p}
export function Preferences({children}:{children:ReactNode}){
 const [theme,setTheme]=useState<Theme>("light");
 const [lang,setLang]=useState<Lang>("ar"),[currency,setCurrency]=useState<Currency>("JOD"),[rates,setRates]=useState<Record<string,number>>({}),[settings,setSettings]=useState<PublicSettings>(fallback);
 useEffect(()=>{const l=localStorage.getItem("nt_lang"),c=localStorage.getItem("nt_currency"),savedTheme=localStorage.getItem("nt_theme");if(savedTheme==="light"||savedTheme==="dark")setTheme(savedTheme);if(l==="ar"||l==="en")setLang(l);if(currencies.includes(c as Currency))setCurrency(c as Currency);api("rates").then(r=>setRates(r.rates)).catch(()=>{});api<PublicSettings>("public-settings").then(s=>{setSettings(s);const saved=localStorage.getItem("nt_currency");if(!s.currencies.includes(saved as Currency))setCurrency(s.defaultCurrency);if(!["ar","en"].includes(localStorage.getItem("nt_lang")??""))setLang(s.defaultLanguage)}).catch(()=>{})},[]);
 useEffect(()=>{document.documentElement.dataset.theme=theme},[theme]);
 useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr"},[lang]);
 const display=(m:Money)=>{try{return convert(m,currency,rates)}catch{return m}};
 const format=(m:Money)=>new Intl.NumberFormat(lang==="ar"?"ar-JO":"en",{style:"currency",currency:display(m).currency}).format(display(m).amount);
 return <C.Provider value={{theme,setTheme:v=>{setTheme(v);localStorage.setItem("nt_theme",v)},settings,lang,currency,setLang:l=>{setLang(l);localStorage.setItem("nt_lang",l)},setCurrency:c=>{setCurrency(c);localStorage.setItem("nt_currency",c)},rates,display,format,t:(a,b)=>tr(lang,a,b)}}>{children}</C.Provider>
}
