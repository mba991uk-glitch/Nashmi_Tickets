"use client";
import {useState,type FormEvent} from "react";
import {LockKeyhole} from "lucide-react";
import {usePreferences} from "../Preferences";
import {api} from "../api";
import {Field,Notice,Panel} from "./ui";

export function SecurityPanel({onChanged}:{onChanged:()=>void}){
 const {t}=usePreferences();
 const [current,setCurrent]=useState(""),[next,setNext]=useState(""),[confirmation,setConfirmation]=useState(""),[otp,setOtp]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function save(e:FormEvent){
  e.preventDefault();if(busy)return;setError("");
  if(next!==confirmation){setError("PASSWORD_MISMATCH");return}
  if(!/^\d{4,200}$/.test(next)&&(next.length<20||next.length>200||!/[A-Z]/.test(next)||!/[0-9]/.test(next)||!/[\p{P}\p{S}]/u.test(next))){setError("ADMIN_ACCESS_WEAK");return}
  setBusy(true);
  try{await api("admin/change-access",{current,next,confirmation,otp});setCurrent("");setNext("");setConfirmation("");setOtp("");onChanged()}
  catch(e){setError((e as Error).message);setOtp("")}
  finally{setBusy(false)}
 }
 return <form className="ad-settings-form" onSubmit={save}>
  <Panel title={t("تغيير مفتاح الدخول الإداري","Change admin access credential")}>
   <div className="ad-form-grid">
    <Field label={t("المفتاح الحالي","Current credential")}><input type="password" autoComplete="current-password" required minLength={4} maxLength={200} value={current} disabled={busy} onChange={e=>setCurrent(e.target.value)}/></Field>
    <Field label={t("المفتاح الجديد","New credential")}><input type="password" autoComplete="new-password" required minLength={4} maxLength={200} value={next} disabled={busy} onChange={e=>setNext(e.target.value)}/></Field>
    <Field label={t("تأكيد المفتاح الجديد","Confirm new credential")}><input type="password" autoComplete="new-password" required minLength={4} maxLength={200} value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></Field>
    <Field label={t("رمز المصادقة (6 أرقام)","Authenticator code (6 digits)")}><input className="ad-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} disabled={busy} placeholder="000000" onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))}/></Field>
   </div>
   <Notice>{t("اختر مفتاحًا رقميًا من 4 أرقام على الأقل، أو مفتاحًا طويلًا من 20 حرفًا يتضمن حرفًا كبيرًا ورقمًا ورمزًا. استخدم رمز مصادقة جديدًا لم يُستخدم في تسجيل الدخول. بعد الحفظ ستحتاج إلى تسجيل الدخول مرة أخرى، وستُلغى جلسات المالك السابقة.","Choose a numeric credential of at least 4 digits, or a long credential of at least 20 characters including an uppercase letter, a number and a symbol. Use a fresh authenticator code not used to sign in. After saving, you will sign in again and previous owner sessions will be revoked.")}</Notice>
   {error&&<Notice error={error}/>}
  </Panel>
  <div className="ad-save-bar"><button type="submit" className="ad-btn primary" disabled={busy}><LockKeyhole size={18}/>{busy?t("جارٍ الحفظ…","Saving…"):t("حفظ المفتاح الجديد","Save new credential")}</button></div>
 </form>
}
