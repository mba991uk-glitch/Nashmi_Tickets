"use client";
import {useEffect,useState,type FormEvent} from "react";
import Link from "next/link";
import {UserRound,Mail,LockKeyhole,ShieldCheck,ArrowRight,LogOut,BookOpen,ChevronLeft,CheckCircle2,Tickets} from "lucide-react";
import {api} from "./api";
import {usePreferences} from "./Preferences";
import {errorLabel} from "@/translations";
import {nationalityOptions} from "@/shared/checkout";
import {mergeAccountProfile,type Profile} from "@/shared/account-profile";
export function authChanged(){try{localStorage.setItem("nt_auth_revision",String(Date.now())+Math.random())}catch{}}
export function AccountPanel({embedded=false}:{embedded?:boolean}){
 const {t,lang}=usePreferences(),[mode,setMode]=useState<"login"|"signup"|"confirm"|"forgot"|"reset"|"email-confirm">("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[token,setToken]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 function switchMode(next:typeof mode){setMode(next);setPassword("");setConfirm("");setError("");setNotice("")}
 useEffect(()=>{const params=new URLSearchParams(location.hash.slice(1)),reset=params.get("reset"),confirm=params.get("confirm"),emailConfirm=params.get("email-confirm");if(reset&&/^[a-f0-9]{64}$/.test(reset)){setToken(reset);setMode("reset");history.replaceState(null,"",location.pathname)}else if(confirm&&/^[a-f0-9]{64}$/.test(confirm)){setToken(confirm);setMode("confirm");history.replaceState(null,"",location.pathname)}else if(emailConfirm&&/^[a-f0-9]{64}$/.test(emailConfirm)){setToken(emailConfirm);setMode("email-confirm");history.replaceState(null,"",location.pathname)}},[]);
 const creating=mode==="signup"||mode==="reset";
 async function submit(e:FormEvent){e.preventDefault();setError("");setNotice("");if(mode==="reset"&&password!==confirm){setError("PASSWORD_MISMATCH");return}setBusy(true);
 try{
  if(mode==="login"){await api("account/login",{email,password});authChanged();location.assign("/my-bookings")}
  if(mode==="signup"){await api("account/signup-start",{email,password,language:lang});setPassword("");setConfirm("");setNotice(t("إذا كان البريد متاحًا، فسيصلك رابط تأكيد التسجيل. الرابط صالح 10 دقائق.","If this email is available, a registration confirmation link will be sent. The link is valid for 10 minutes."))}
  if(mode==="confirm"){await api("account/signup-confirm",{token});authChanged();location.assign("/my-bookings")}
  if(mode==="email-confirm"){await api("account/email-change-confirm",{token});authChanged();location.assign("/login")}
  if(mode==="forgot"){await api("account/reset-start",{email,language:lang});setNotice(t("إذا كان لديك حساب، ستصلك رسالة لاستعادة كلمة المرور.","If an account exists, we will send a password reset email."))}
  if(mode==="reset"){await api("account/reset-finish",{token,password});authChanged();switchMode("login");setNotice(t("تم تغيير كلمة المرور. سجل الدخول مجددًا.","Password changed. Sign in again."))}
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <section className="login-card customer-account-card"><div className="customer-account-heading"><span className="customer-icon"><UserRound size={23}/></span><div><h2>{mode==="login"?t("تسجيل الدخول","Sign in"):mode==="forgot"?t("استعادة كلمة المرور","Recover password"):mode==="reset"?t("كلمة مرور جديدة","New password"):mode==="confirm"?t("تأكيد التسجيل","Confirm registration"):mode==="email-confirm"?t("تأكيد البريد الجديد","Confirm new email"):t("إنشاء حساب","Create account")}</h2><p>{t("حسابك الشخصي لدى Nashmi Tickets","Your personal Nashmi Tickets account")}</p></div></div>
 <form onSubmit={submit} className="customer-form">
 {mode!=="reset"&&mode!=="confirm"&&mode!=="email-confirm"&&<label className="form-field">{t("البريد الإلكتروني","Email")}<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>}
 {mode==="confirm"&&<p className="customer-notice">{t("اضغط تأكيد التسجيل لإكمال إنشاء حسابك والدخول مباشرة.","Press confirm registration to complete your account and sign in directly.")}</p>}
 {mode==="email-confirm"&&<p className="customer-notice">{t("اضغط تأكيد البريد الجديد لإتمام تغيير بريد حسابك.","Press confirm to finish changing your account email.")}</p>}
 {(mode==="login"||creating)&&<label className="form-field">{t("كلمة المرور","Password")}<input type="password" autoComplete={creating?"new-password":"current-password"} required minLength={creating?8:undefined} maxLength={512} value={password} onChange={e=>setPassword(e.target.value)}/>{creating&&<small>{t("8 حروف على الأقل، وفيها حرف كبير ورقم ورمز","At least 8 characters with an uppercase letter, a number and a symbol")}</small>}</label>}
 {mode==="reset"&&<label className="form-field">{t("تأكيد كلمة المرور","Confirm password")}<input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}
 {error&&<p className="error" role="alert">{errorLabel(lang,error)}</p>}{notice&&<p className="customer-notice" role="status">{notice}</p>}
 <button className="primary" disabled={busy}>{mode==="login"?t("دخول","Sign in"):mode==="signup"||mode==="forgot"?t("إرسال","Send"):mode==="reset"?t("حفظ كلمة المرور","Save password"):mode==="email-confirm"?t("تأكيد البريد الجديد","Confirm new email"):t("تأكيد التسجيل","Confirm registration")}</button>
 </form>
 <div className="customer-auth-links">{mode==="login"?<><button type="button" onClick={()=>switchMode("forgot")} disabled={busy}>{t("نسيت كلمة المرور؟","Forgot password?")}</button><button type="button" onClick={()=>switchMode("signup")} disabled={busy}>{t("إنشاء حساب جديد","Create an account")}</button></>:<button type="button" onClick={()=>switchMode("login")} disabled={busy}>{t("العودة لتسجيل الدخول","Back to sign in")}</button>}{!embedded&&<Link href="/my-bookings">{t("الوصول للحجوزات برمز البريد","Access bookings with an email code")}</Link>}</div>
 </section>
}
type AccountView="overview"|"profile"|"passport"|"security"|"email-change"|"password";
function accountView(hash:string):AccountView{
 const value=hash.slice(1);
 return value==="profile"||value==="passport"||value==="security"||value==="email-change"||value==="password"?value:"overview";
}
export function AccountPage(){
 const {t,lang}=usePreferences(),[status,setStatus]=useState<{mode:string;email?:string;profile?:Profile}|null>(null),[view,setView]=useState<AccountView>("overview"),[current,setCurrent]=useState(""),[password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[newEmail,setNewEmail]=useState(""),[emailCode,setEmailCode]=useState(""),[emailStep,setEmailStep]=useState<"start"|"code"|"sent">("start");
 useEffect(()=>{
  if(location.hash.startsWith("#reset=")||location.hash.startsWith("#confirm=")||location.hash.startsWith("#email-confirm=")){setStatus({mode:"guest"});return}
  const sync=()=>setView(accountView(location.hash));
  sync();window.addEventListener("hashchange",sync);window.addEventListener("popstate",sync);
  api("account/status").then(setStatus).catch(()=>setStatus({mode:"guest"}));
  return()=>{window.removeEventListener("hashchange",sync);window.removeEventListener("popstate",sync)};
 },[]);
 useEffect(()=>{setError("");setNotice("");setCurrent("");setPassword("");setConfirm("");window.scrollTo({top:0})},[view]);
 async function logout(){setBusy(true);setError("");try{await api("account/logout",{});authChanged();location.assign("/login")}catch(e){setError((e as Error).message);setBusy(false)}}
 async function change(e:FormEvent){e.preventDefault();if(password!==confirm){setError("PASSWORD_MISMATCH");return}setBusy(true);setError("");try{await api("account/change-password",{current,password});authChanged();location.assign("/login")}catch(e){setError((e as Error).message);setBusy(false)}}
 async function saveProfile(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  const updated=mergeAccountProfile(status?.profile,view==="passport"?"passport":"profile",new FormData(e.currentTarget));
  try{await api("account/profile",updated);setStatus(s=>s?{...s,profile:updated}:s);setNotice(t("تم حفظ التعديلات بنجاح.","Changes saved successfully."))}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function startEmailChange(e:FormEvent){e.preventDefault();setBusy(true);setError("");setNotice("");try{await api("account/email-change-start",{email:newEmail,language:lang});setEmailStep("code");setNotice(t("أرسلنا رمزًا من 6 أرقام إلى بريدك القديم. الرمز صالح 10 دقائق.","We sent a 6-digit code to your old email. It is valid for 10 minutes."))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function verifyEmailChange(e:FormEvent){e.preventDefault();setBusy(true);setError("");setNotice("");try{await api("account/email-change-verify",{code:emailCode,language:lang});setEmailStep("sent");setEmailCode("");setNotice(t("أرسلنا رابط تأكيد إلى بريدك الجديد. لن يتغير بريدك إلا بعد ضغط الرابط.","We sent a confirmation link to your new email. Your email will not change until you press it."))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const profile=status?.profile??{},countries=nationalityOptions(lang);
 const textField=(name:keyof Profile,label:string,props:React.InputHTMLAttributes<HTMLInputElement>={})=><label className="form-field" key={name}>{label}<input name={name} defaultValue={profile[name]??""} maxLength={80} {...props}/></label>;
 const countryField=(name:keyof Profile,label:string)=><label className="form-field" key={name}>{label}<select name={name} defaultValue={profile[name]??""}><option value="">{t("اختر الدولة","Choose country")}</option>{countries.map(c=><option key={c.code} value={c.code}>{c.label}</option>)}</select></label>;
 const row=(id:AccountView,Icon:typeof UserRound,title:string,subtitle:string)=><a className="account-nav-row" href={"#"+id}><span className="account-nav-icon"><Icon size={25} aria-hidden="true"/></span><span className="account-nav-copy"><strong>{title}</strong><small>{subtitle}</small></span><ChevronLeft className="account-chevron" size={20} aria-hidden="true"/></a>;
 const titles:Record<AccountView,string>={overview:t("حسابي","My account"),profile:t("المعلومات الشخصية","Personal information"),passport:t("وثائق السفر","Travel documents"),security:t("الأمان","Security"),"email-change":t("تغيير البريد الإلكتروني","Change email"),password:t("تغيير كلمة المرور","Change password")};
 const feedback=<>{error&&<p role="alert" className="error">{errorLabel(lang,error)}</p>}{notice&&<p className="account-feedback" role="status"><CheckCircle2 size={18}/>{notice}</p>}</>;
 if(!status||status.mode!=="account")return <section className="container content-page customer-page"><header className="page-heading booking-status-hero"><ShieldCheck size={28}/><h1>{titles.overview}</h1><p>{t("إدارة حسابك والوصول إلى حجوزاتك بأمان.","Manage your account and securely access your trips.")}</p></header>{!status?<div className="loading"><div className="spinner"/></div>:<AccountPanel/>}</section>;
 return <section className="container content-page customer-page account-dashboard">
 {view==="overview"?<>
  <header className="account-hero">
   <div className="account-hero-content"><span className="account-avatar"><UserRound size={32} aria-hidden="true"/></span><div className="account-identity"><h1>{titles.overview}</h1><strong>{profile.firstName?t("مرحباً، ","Hello, ")+profile.firstName:t("مرحباً بك","Welcome")}</strong><p dir="ltr">{status.email}</p><small className="account-verified"><CheckCircle2 size={17} aria-hidden="true"/>{t("تم التحقق من البريد","Email verified")}</small></div></div>
   <Link className="account-gold-button" href="/my-bookings"><Tickets size={21}/>{t("حجوزاتي","My bookings")}</Link>
  </header>
  <nav className="account-nav" aria-label={t("إدارة الحساب","Account management")}>
   {row("profile",UserRound,titles.profile,t("الاسم، الهاتف وتاريخ الميلاد","Name, phone and date of birth"))}
   {row("passport",BookOpen,titles.passport,t("جواز السفر والجنسية","Passport and nationality"))}
   {row("security",ShieldCheck,titles.security,t("البريد الإلكتروني وكلمة المرور","Email and password"))}
  </nav>
  <p className="account-privacy"><ShieldCheck size={19}/>{t("بياناتك الشخصية محفوظة بصورة مشفرة.","Your personal information is stored encrypted.")}</p>
  {feedback}
  <button className="account-signout" disabled={busy} onClick={logout}><LogOut size={20}/>{t("تسجيل الخروج","Sign out")}</button>
 </>:<>
  <header className="account-detail-header"><a className="account-back" href={view==="email-change"||view==="password"?"#security":"#overview"} aria-label={t("العودة","Back")}><ArrowRight size={23}/></a><h1>{titles[view]}</h1></header>
  {(view==="profile"||view==="passport")&&<form key={view} className="account-edit-form customer-form" onSubmit={saveProfile}>
   {view==="profile"?<>
    {textField("firstName",t("الاسم","First name"),{autoComplete:"given-name"})}
    {textField("lastName",t("اسم العائلة","Last name"),{autoComplete:"family-name"})}
    {textField("birthday",t("تاريخ الميلاد","Date of birth"),{type:"date",max:new Date().toISOString().slice(0,10)})}
    {textField("phone",t("رقم الهاتف الدولي","International phone number"),{type:"tel",dir:"ltr",autoComplete:"tel",placeholder:"+962790123456",maxLength:24})}
    <label className="form-field">{t("الجنس","Gender")}<select name="gender" defaultValue={profile.gender??""}><option value="">{t("اختر الجنس","Choose gender")}</option><option value="M">{t("ذكر","Male")}</option><option value="F">{t("أنثى","Female")}</option></select></label>
   </>:<>
    {textField("passportNumber",t("رقم جواز السفر","Passport number"),{autoComplete:"off",maxLength:24,pattern:"[A-Za-z0-9]{4,24}"})}
    {textField("passportExpiry",t("تاريخ انتهاء الجواز","Passport expiry date"),{type:"date"})}
    {countryField("nationality",t("الجنسية","Nationality"))}
    {countryField("passportIssueCountry",t("بلد إصدار الجواز","Passport issuing country"))}
   </>}
   {feedback}<button className="account-gold-button" disabled={busy}>{t("حفظ التعديلات","Save changes")}</button>
  </form>}
  {view==="security"&&<nav className="account-nav" aria-label={titles.security}>
   {row("email-change",Mail,titles["email-change"],t("تحديث بريد حسابك والتحقق منه","Update and verify your account email"))}
   {row("password",LockKeyhole,titles.password,t("إدارة كلمة مرور حسابك","Manage your account password"))}
  </nav>}
  {view==="email-change"&&<form className="account-edit-form customer-form" onSubmit={emailStep==="code"?verifyEmailChange:startEmailChange}>
   {emailStep==="start"&&<label className="form-field">{t("البريد الإلكتروني الجديد","New email")}<input type="email" autoComplete="email" required maxLength={254} value={newEmail} onChange={e=>setNewEmail(e.target.value)}/></label>}
   {emailStep==="code"&&<label className="form-field">{t("الرمز المرسل إلى بريدك القديم","Code sent to your old email")}<input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={emailCode} onChange={e=>setEmailCode(e.target.value)}/></label>}
   {emailStep==="sent"&&!notice&&<p className="account-feedback">{t("راجع بريدك الجديد لإتمام التأكيد.","Check your new email to complete confirmation.")}</p>}
   {feedback}
   {emailStep!=="sent"&&<button disabled={busy} className="account-gold-button">{emailStep==="code"?t("تأكيد الرمز وإرسال رابط للبريد الجديد","Confirm code and send link to new email"):t("إرسال رمز إلى بريدي القديم","Send a code to my old email")}</button>}
   {emailStep!=="start"&&<button type="button" className="account-signout" disabled={busy} onClick={()=>{setEmailStep("start");setEmailCode("");setNewEmail("");setNotice("");setError("")}}>{t("البدء من جديد","Start again")}</button>}
  </form>}
  {view==="password"&&<form className="account-edit-form customer-form" onSubmit={change}>{[[t("كلمة المرور الحالية","Current password"),current,setCurrent],[t("كلمة المرور الجديدة","New password"),password,setPassword],[t("تأكيد كلمة المرور الجديدة","Confirm new password"),confirm,setConfirm]].map(([label,value,set],i)=><label className="form-field" key={i}>{label as string}<input type="password" autoComplete={i===0?"current-password":"new-password"} required minLength={i===0?undefined:8} value={value as string} onChange={e=>(set as (v:string)=>void)(e.target.value)}/></label>)}{feedback}<button disabled={busy} className="account-gold-button">{t("حفظ كلمة المرور","Save password")}</button></form>}
 </>}
 </section>
}
