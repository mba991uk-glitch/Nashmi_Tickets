"use client";
import {api} from "./api";
import Link from "next/link";
import {House,Tickets,Plane,Hotel,Compass,ShieldCheck,MapPin,BriefcaseBusiness,ChevronDown,Sun,Moon,Headset,FileText,UserRound,LogOut,Mail,BookOpen,LogIn,UserPlus} from "lucide-react";
import {currencies,type Currency} from "@/server/pricing/money";
import {pageLabel,type Page} from "@/translations";
import {usePreferences} from "./Preferences";
import {InstallApp} from "./InstallApp";
import {useEffect,useRef,useState,useId,type ReactNode} from "react";
export function Logo(){return <Link href="/" className="jet-brand" aria-label="Nashmi Tickets"><img width="38" height="38" src="/nashmi-mark.png" alt=""/><span dir="ltr">Nashmi<span> Tickets</span></span></Link>}
const services=[["flights",Plane],["hotels",Hotel],["adventures",Compass]] as const;
const dockItems=[["home",House],["flights",Plane],["hotels",Hotel],["my-bookings",Tickets]] as const;
function FooterGroup({title,icon:Icon,links,lang}:{title:string;icon:typeof Plane;links:readonly string[];lang:"ar"|"en"}){
 const [open,setOpen]=useState(false),id=useId();
 return <section className="footer-group" data-expanded={open}>
  <h3 className="footer-desktop-title">{title}</h3>
  <h3 className="footer-mobile-title"><button type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}><Icon aria-hidden="true" size={21}/><span>{title}</span><ChevronDown className="footer-chevron" aria-hidden="true" size={17}/></button></h3>
  <div id={id} className="footer-group-links">{links.map(p=><Link key={p} href={"/"+p}>{pageLabel(lang,p)}</Link>)}</div>
 </section>;
}
function AccountMenu({account,t}:{account:boolean;t:(ar:string,en:string)=>string}){
 const [open,setOpen]=useState(false),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(ref.current&&!ref.current.contains(e.target as Node))setOpen(false)};const esc=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false)};document.addEventListener("mousedown",close);document.addEventListener("keydown",esc);return()=>{document.removeEventListener("mousedown",close);document.removeEventListener("keydown",esc)}},[open]);
 async function logout(){try{await api("account/logout",{})}catch{}try{localStorage.setItem("nt_auth_revision",String(Date.now())+Math.random())}catch{}location.assign("/login")}
 return <div className="account-menu" ref={ref}>
  <button type="button" className={"customer-header-link"+(account?" signed-in":"")} aria-haspopup="menu" aria-expanded={open} aria-label={account?t("حسابي","My account"):t("تسجيل الدخول","Sign in")} title={account?t("حسابي","My account"):t("تسجيل الدخول","Sign in")} onClick={()=>setOpen(!open)}><UserRound size={19}/></button>
  {open&&<div className="account-dropdown" role="menu">
   <div className="account-dropdown-security"><ShieldCheck size={22}/><div><strong>{t("معلوماتك مشفرة ومحمية","Your information is encrypted and protected")}</strong><small>{t("بياناتك وجواز سفرك محفوظة مشفرة ولا يستطيع أحد قراءتها، ولا تظهر إلا لك بعد تسجيل دخولك.","Your details and passport are stored encrypted and no one can read them. They are shown only to you after you sign in.")}</small></div></div>
   {account?<>
    <a role="menuitem" href="/login#overview" onClick={()=>setOpen(false)}><UserRound size={18}/>{t("حسابي","My account")}</a>
    <Link role="menuitem" href="/my-bookings" onClick={()=>setOpen(false)}><BriefcaseBusiness size={18}/>{t("حجوزاتي","My bookings")}</Link>
    <a role="menuitem" href="/login#profile" onClick={()=>setOpen(false)}><BookOpen size={18}/>{t("المعلومات الشخصية","Personal information")}</a>
    <a role="menuitem" href="/login#passport" onClick={()=>setOpen(false)}><BookOpen size={18}/>{t("وثائق السفر","Travel documents")}</a>
    <a role="menuitem" href="/login#email-change" onClick={()=>setOpen(false)}><Mail size={18}/>{t("تغيير البريد الإلكتروني","Change email")}</a>
    <button type="button" role="menuitem" className="account-dropdown-logout" onClick={logout}><LogOut size={18}/>{t("تسجيل الخروج","Sign out")}</button>
   </>:<>
    <Link role="menuitem" href="/login" onClick={()=>setOpen(false)}><LogIn size={18}/>{t("تسجيل الدخول","Sign in")}</Link>
    <Link role="menuitem" href="/login" onClick={()=>setOpen(false)}><UserPlus size={18}/>{t("إنشاء حساب جديد","Create an account")}</Link>
    <Link role="menuitem" href="/my-bookings" onClick={()=>setOpen(false)}><BriefcaseBusiness size={18}/>{t("حجوزاتي","My bookings")}</Link>
   </>}
  </div>}
 </div>;
}
export function Shell({page,children,sandbox=false}:{page:Page;children:ReactNode;sandbox?:boolean}){
 const [welcome,setWelcome]=useState(false);
 useEffect(()=>{if(page!=="home"){setWelcome(false);return}if(window.matchMedia("(display-mode: standalone)").matches&&!localStorage.getItem("nt_welcome_v2"))setWelcome(true)},[page]);
 const {lang,setLang,currency,setCurrency,t,settings,theme,setTheme}=usePreferences();const [account,setAccount]=useState(false);
 useEffect(()=>{api("account/status").then(r=>setAccount(r.mode==="account")).catch(()=>{});const reload=(e:StorageEvent)=>{if(e.key==="nt_auth_revision")location.reload()};const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()};window.addEventListener("storage",reload);window.addEventListener("pageshow",restore);return()=>{window.removeEventListener("storage",reload);window.removeEventListener("pageshow",restore)}},[page]);
 useEffect(()=>{if("serviceWorker"in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{})},[]);
 return <><div className="nt-storefront" data-page={page}>{welcome&&<section role="dialog" aria-modal="true" aria-labelledby="jet-intro-title" className="jet-welcome">
 <img src="/nashmi-mark.png" width="56" height="56" alt="Nashmi Tickets"/>
 <h1 id="jet-intro-title">{t("اعثر على رحلتك القادمة","Find your next flight")}</h1>
 <button autoFocus className="primary" onClick={()=>{setWelcome(false);localStorage.setItem("nt_welcome_v2","1")}}>{t("ابدأ","Start")}</button></section>}
 <header className="site-header"><div className="nav-wrap"><Logo/><nav className="nav-links" aria-label={t("التنقل","Navigation")}>{services.map(([key,Icon])=><Link className={page===key?"active":""} href={"/"+key} key={key}><Icon size={18}/>{pageLabel(lang,key)}</Link>)}<Link href="/my-bookings" className={page==="my-bookings"||page==="payment-return"?"active":""}><BriefcaseBusiness size={18}/>{pageLabel(lang,"my-bookings")}</Link></nav><div className="header-controls"><AccountMenu account={account} t={t}/><button className="theme-toggle" type="button" aria-label={theme==="dark"?t("الوضع الفاتح","Light mode"):t("الوضع الغامق","Dark mode")} title={theme==="dark"?t("الوضع الفاتح","Light mode"):t("الوضع الغامق","Dark mode")} onClick={()=>setTheme(theme==="dark"?"light":"dark")}>{theme==="dark"?<Sun size={20}/>:<Moon size={20}/>}</button><label className="currency-select"><select aria-label={t("العملة","Currency")} value={currency} onChange={e=>setCurrency(e.target.value as Currency)}>{settings.currencies.map(c=><option key={c}>{c}</option>)}</select></label><button className="language" type="button" aria-label={lang==="ar"?"English":"العربية"} title={lang==="ar"?"English":"العربية"} onClick={()=>setLang(lang==="ar"?"en":"ar")}>{lang==="ar"?"EN":"AR"}</button></div></div><InstallApp visible={page==="home"}/></header>
 {sandbox&&<div role="status" className="sandbox-notice">{t("الوضع التجريبي — لا تُستخدم بطاقات دفع حقيقية ولا تُصدر تذاكر فعلية.","Test mode — do not enter real payment card details. No real tickets are issued.")}</div>}<main>{children}</main>
 <nav className="jet-dock" aria-label={t("التنقل السريع","Quick navigation")}>
 {dockItems.map(([key,Icon])=><Link key={key} href={key==="home"?"/":"/"+key} aria-current={page===key||page==="payment-return"&&key==="my-bookings"?"page":undefined} onClick={()=>{if(page===key)window.scrollTo({top:0})}}><Icon size={21}/><span>{pageLabel(lang,key)}</span></Link>)}
 </nav><footer><div className="footer-inner">
 <section className="footer-brand"><Logo/><p>{t("رحلاتك وحجوزاتك في مكان واحد.","Your trips and bookings in one place.")}</p><small><MapPin size={14}/>{t("الأردن","Jordan")}</small></section>
 <FooterGroup title={t("اكتشف","Explore")} icon={Plane} links={["flights","hotels","adventures","my-bookings"]} lang={lang}/>
 <FooterGroup title={t("المساعدة","Support")} icon={Headset} links={["about","contact","faq"]} lang={lang}/>
 <FooterGroup title={t("المعلومات القانونية","Legal")} icon={FileText} links={["terms","privacy","refund-policy","cookies"]} lang={lang}/>
 </div><div className="footer-bottom"><span>© {new Date().getFullYear()} Nashmi Tickets</span><span className="footer-secure"><ShieldCheck size={17}/>{t("الدفع الآمن عبر أداة الدفع المعتمدة","Secure payments via the official payment form")}</span><a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Exchange rates by ExchangeRate-API</a></div></footer></div></>
}
