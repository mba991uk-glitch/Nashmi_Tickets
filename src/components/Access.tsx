"use client";
import {useState} from "react";
import {Logo} from "./Shell";
import {api} from "./api";
import {LockKeyhole} from "lucide-react";
export function Access(){const [code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 return <main className="gate"><div className="gate-card"><Logo/><div className="gate-symbol"><LockKeyhole/></div><h1>دخول آمن إلى Nashmi Tickets</h1><p>أدخل رمز الوصول الخاص بالموقع.</p><form method="post" onSubmit={async e=>{e.preventDefault();const entered=String(new FormData(e.currentTarget).get("code")??"");setBusy(true);setError(false);try{await api("access",{code:entered});location.reload()}catch{setError(true)}finally{setBusy(false)}}}><input name="code" type="password" autoComplete="current-password" aria-label="رمز الوصول" value={code} onChange={e=>setCode(e.target.value)} required/><button className="primary" disabled={busy}>{busy?"جارٍ التحقق…":"دخول"}</button>{error&&<p role="alert" className="error">تعذر الدخول. تحقق من الرمز.</p>}</form></div></main>
}
