"use client";
import {useEffect,useState} from "react";
import {LayoutDashboard,Ticket,UsersRound,CreditCard,RotateCcw,ChartNoAxesCombined,Plane,Coins,FilePenLine,Mail,ShieldCheck,ScrollText,Settings,Menu,X,LogOut,Globe,ArrowUpRight,LockKeyhole,PanelRightOpen,ChevronDown,Headset,Activity,Sun,Moon} from "lucide-react";
import {usePreferences} from "./Preferences";
import {api} from "./api";
import {useInstallApp,InstallAppAction} from "./InstallApp";
import type {AdminPermission,AdminRole} from "@/server/admin/roles";
import {SupportTicketsPanel} from "./admin/SupportTicketsPanel";
import {ServiceRequestsPanel} from "./admin/ServiceRequestsPanel";
import {Overview} from "./admin/Overview";
import {BookingsPanel,BookingDetail} from "./admin/BookingsPanel";
import {SettingsPanel} from "./admin/SettingsPanel";
import {SecurityPanel} from "./admin/SecurityPanel";
import {FinanceCenter} from "./admin/FinanceCenter";
import {OperationsCenter} from "./admin/OperationsCenter";
import {Customers,EmailPanel,StaffPanel,AuditPanel} from "./admin/Operations";
import {Field,Notice,Pending} from "./admin/ui";
const sections=[
 ["overview","نظرة عامة","Overview",LayoutDashboard,"overview"],
 ["operations-center","مركز التشغيل","Operations centre",Activity,"operations"],
 ["bookings","الحجوزات","Bookings",Ticket,"bookings"],
 ["customers","العملاء","Customers",UsersRound,"customers"],
 ["service-requests","طلبات خدمة العملاء","Service requests",Headset,"operations"],
 ["support-tickets","تذاكر الدعم","Support tickets",Mail,"operations"],
 ["payments","المدفوعات","Payments",CreditCard,"payments"],
 ["refunds","الإلغاء والاسترداد","Refunds & cancellations",RotateCcw,"bookings"],
 ["finance","الأرباح والتقارير","Finance & reports",ChartNoAxesCombined,"finance"],
 ["services","الخدمات والأسعار","Services & pricing",Plane,"settings"],
 ["currencies","العملات واللغة","Currencies & language",Coins,"settings"],
 ["content","المحتوى والوجهات","Pages & destinations",FilePenLine,"content"],
 ["email","البريد الإلكتروني","Email delivery",Mail,"email"],
 ["staff","الموظفون والصلاحيات","Staff & permissions",ShieldCheck,"staff"],
 ["audit","سجل التدقيق","Audit trail",ScrollText,"audit"],
 ["settings","إعدادات الشركة","Business settings",Settings,"settings"],
 ["security","الأمان","Security",LockKeyhole,"staff"]
] as const;
type Section=typeof sections[number][0];
type AdminTheme="light"|"dark";
type UnreadCounts={serviceRequests:number;supportTickets:number};
const noUnread:UnreadCounts={serviceRequests:0,supportTickets:0};
type Me={id:string;name:string;role:AdminRole;permissions:AdminPermission[];environment:"sandbox"|"production"};
function Brand(){return <div className="ad-brand"><img width="42" height="42" src="/nashmi-mark.png" alt=""/><div><b>Nashmi <span>Tickets</span></b><small>CONTROL CENTER</small></div></div>}
export function Admin(){
 const {lang,t,setLang}=usePreferences();const [me,setMe]=useState<Me|null>(null),[checking,setChecking]=useState(true),[credentialChanged,setCredentialChanged]=useState(false),[username,setUsername]=useState(""),[access,setAccess]=useState(""),[otp,setOtp]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[section,setSection]=useState<Section>("overview"),[drawer,setDrawer]=useState(false),[booking,setBooking]=useState<string|null>(null);
 const installApp=useInstallApp(true);
 const [adminTheme,setAdminTheme]=useState<AdminTheme>("light"),[unread,setUnread]=useState<UnreadCounts>(noUnread);
 useEffect(()=>{try{const saved=localStorage.getItem("nt_admin_theme");if(saved==="light"||saved==="dark")setAdminTheme(saved)}catch{}},[]);
 function toggleTheme(){const next=adminTheme==="dark"?"light":"dark";setAdminTheme(next);try{localStorage.setItem("nt_admin_theme",next)}catch{}}
 const themeLabel=adminTheme==="dark"?t("الوضع النهاري","Light mode"):t("الوضع الليلي","Dark mode");
 const themeButton=<button type="button" className="ad-icon-btn ad-theme-toggle" onClick={toggleTheme} title={themeLabel} aria-label={themeLabel}>{adminTheme==="dark"?<Sun size={19}/>:<Moon size={19}/>}</button>;
 const canReadNotifications=!!me?.permissions.includes("operations");
 useEffect(()=>{
  if(!canReadNotifications){setUnread(noUnread);return}
  let active=true;let request:AbortController|null=null;
  async function refresh(){if(!active||document.visibilityState==="hidden"||request)return;request=new AbortController();try{const counts=await api<UnreadCounts>("admin/unread-counts",undefined,request.signal);if(active)setUnread(counts)}catch{}finally{request=null}}
  const timer=window.setInterval(refresh,10000);void refresh();
  window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);
  return()=>{active=false;request?.abort();window.clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh)};
 },[me?.id,canReadNotifications,section]);
 const notificationCount=(name:Section)=>canReadNotifications?(name==="service-requests"?unread.serviceRequests:name==="support-tickets"?unread.supportTickets:0):0;
 const totalUnread=canReadNotifications?unread.serviceRequests+unread.supportTickets:0;
 useEffect(()=>{if("serviceWorker" in navigator)navigator.serviceWorker.register("/admin-sw.js",{scope:"/admin"}).catch(()=>{})},[]);
 async function load(){try{const m=await api<Me>("admin/me");setMe(m)}catch(e){if((e as Error).message!=="ACCESS_DENIED")setError((e as Error).message);setMe(null)}finally{setChecking(false)}}
 useEffect(()=>{load()},[]);useEffect(()=>{function changed(){const tab=new URLSearchParams(location.search).get("tab");if(sections.some(s=>s[0]===tab))setSection(tab as Section)}changed();window.addEventListener("popstate",changed);return()=>window.removeEventListener("popstate",changed)},[]);
 function go(s:Section){setSection(s);setDrawer(false);setBooking(null);history.replaceState(null,"","/admin"+(s==="overview"?"":"?tab="+s));window.scrollTo({top:0,behavior:"instant"})}
 async function login(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{await api("admin/login",{username:username.trim()||"owner",access,otp});setAccess("");setOtp("");setCredentialChanged(false);await load()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function signout(){setBusy(true);try{await api("admin/logout",{});setMe(null);setUnread(noUnread);setDrawer(false);go("overview")}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 if(checking)return <div className="ad-root" data-admin-theme={adminTheme}><Pending/></div>;
 if(!me)return <div className="ad-login" data-admin-theme={adminTheme}><div className="ad-login-brand"><Brand/><div className="ad-top-controls">{themeButton}<button className="ad-btn" onClick={()=>setLang(lang==="ar"?"en":"ar")}><Globe size={17}/>{lang==="ar"?"EN":"عربي"}</button></div></div><div className="ad-login-panel"><div className="ad-login-message"><LockKeyhole size={36}/><h1>{t("مركز إدارة Nashmi Tickets","Nashmi Tickets control center")}</h1><p>{t("دخول آمن للمالك والموظفين المعتمدين.","Secure access for the owner and authorized staff.")}</p></div><form className="ad-login-form" onSubmit={login}><h2>{t("تسجيل الدخول","Sign in")}</h2>{credentialChanged&&<Notice>{t("تم تغيير المفتاح بنجاح. سجّل الدخول بالمفتاح الجديد ورمز مصادقة جديد.","Credential changed successfully. Sign in with your new credential and a fresh authenticator code.")}</Notice>}<Field label={t("اسم المستخدم (اختياري للمالك)","Username (optional for owner)")}><input value={username} placeholder="owner" autoComplete="username" onChange={e=>setUsername(e.target.value)}/></Field><Field label={t("مفتاح الدخول الإداري","Admin access credential")}><input type="password" autoComplete="current-password" minLength={username.trim()&&username.trim().toLowerCase()!=="owner"?20:4} required value={access} onChange={e=>setAccess(e.target.value)}/></Field><Field label={t("رمز المصادقة (6 أرقام)","Authenticator code (6 digits)")}><input className="ad-otp" pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" required value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))}/></Field><small className="ad-muted">{t("أدخل الرمز الحالي المتغير من تطبيق المصادقة، وليس مفتاح الإعداد الطويل.","Enter the current rotating code, not the long setup key.")}</small>{error&&<Notice error={error}/>}<button className="ad-btn primary" disabled={busy}>{busy?t("جارٍ التحقق…","Verifying…"):t("دخول","Sign in")}</button><InstallAppAction visible={true} app={installApp} admin/><a className="ad-link" href="https://nashmitickets.com/">{t("العودة إلى الموقع","Return to site")} <ArrowUpRight size={17}/></a></form></div></div>;
 const allowed=sections.filter(s=>me.permissions.includes(s[4])&&(s[0]!=="security"||me.id==="owner"&&me.role==="owner"));const current=allowed.find(s=>s[0]===section)??allowed[0];const active=current[0];const groups=[allowed.slice(0,1),allowed.filter(s=>["operations-center","bookings","customers","service-requests","support-tickets","payments","refunds","finance"].includes(s[0])),allowed.filter(s=>["services","currencies","content","email"].includes(s[0])),allowed.filter(s=>["staff","audit","settings","security"].includes(s[0]))];const operator=me.permissions.includes("operations");
 return <div className="ad-root" data-admin-theme={adminTheme}><aside className={"ad-sidebar"+(drawer?" open":"")}><Brand/><div className="ad-side-scroll">{groups.map((g,i)=>g.length>0&&<nav key={i} aria-label={[t("الرئيسية","Overview"),t("إدارة النشاط","Operations"),t("إدارة المنصة","Platform"),t("النظام","System")][i]}>{i>0&&<span className="ad-nav-group">{[null,t("إدارة النشاط","Operations"),t("إدارة المنصة","Platform"),t("النظام","System")][i]}</span>}{g.map(([s,ar,en,Icon])=><button type="button" className={s===active?"active":""} key={s} onClick={()=>go(s)}><Icon size={20}/><span className="ad-nav-label">{t(ar,en)}</span>{notificationCount(s)>0&&<span className="ad-nav-unread" aria-label={t("غير مقروء: ","Unread: ")+notificationCount(s)}>{notificationCount(s)}</span>}</button>)}</nav>)}</div><div className="ad-side-footer"><InstallAppAction visible={true} app={installApp} admin/><a href="https://nashmitickets.com/"><ArrowUpRight size={18}/>{t("زيارة الموقع","Visit website")}</a><button type="button" disabled={busy} onClick={signout}><LogOut size={18}/>{t("تسجيل الخروج","Sign out")}</button></div></aside>{drawer&&<button className="ad-overlay" aria-label={t("إغلاق القائمة","Close navigation")} onClick={()=>setDrawer(false)}/>}<div className="ad-workspace"><header className="ad-top"><div className="ad-top-title"><button type="button" className="ad-icon-btn ad-menu-toggle" aria-label={t("القائمة الإدارية","Admin menu")} onClick={()=>setDrawer(!drawer)}>{drawer?<X/>:<Menu/>}{!drawer&&totalUnread>0&&<span className="ad-menu-unread" aria-label={t("غير مقروء: ","Unread: ")+totalUnread}>{totalUnread}</span>}</button><div><span className="ad-breadcrumb">Nashmi Tickets / {t("الإدارة","Admin")}</span><h1>{t(current[1],current[2])}</h1></div></div><div className="ad-top-controls"><span className="ad-env"><i/>{me.environment==="sandbox"?"Sandbox":t("إنتاج","Production")}</span><button className="ad-icon-btn" onClick={()=>setLang(lang==="ar"?"en":"ar")} aria-label={lang==="ar"?"English":"العربية"}><Globe size={19}/><span>{lang==="ar"?"EN":"ع"}</span></button>{themeButton}<span className="ad-avatar" title={me.name}>{me.name.slice(0,1).toUpperCase()}</span></div></header><main className="ad-main">{error&&<Notice error={error}/>}
 {active==="overview"?<Overview open={setBooking} goBookings={()=>go("bookings")} showBookings={me.permissions.includes("bookings")}/>:active==="bookings"||active==="payments"||active==="refunds"?<BookingsPanel key={active} mode={active} open={setBooking}/>:active==="customers"?<Customers open={setBooking}/>:active==="support-tickets"?<SupportTicketsPanel/>:active==="service-requests"?<ServiceRequestsPanel openBooking={setBooking}/>:active==="operations-center"?<OperationsCenter open={setBooking}/>:active==="finance"?<FinanceCenter/>:active==="services"||active==="currencies"||active==="content"||active==="settings"?<SettingsPanel key={active} section={active==="settings"?"business":active}/>:active==="security"?<SecurityPanel onChanged={()=>{setError("");setAccess("");setOtp("");setUsername("");setCredentialChanged(true);setMe(null);go("overview")}}/>:active==="email"?<EmailPanel/>:active==="staff"?<StaffPanel/>:<AuditPanel/>}</main></div>{booking&&<BookingDetail key={booking} id={booking} close={()=>setBooking(null)} canOperate={operator}/>}</div>
}
