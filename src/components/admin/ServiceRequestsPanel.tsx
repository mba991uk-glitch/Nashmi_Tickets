"use client";
import {useState} from "react";
import {RefreshCw,Headset,X,ChevronDown} from "lucide-react";
import {usePreferences} from "../Preferences";
import {api} from "../api";
import {Panel,Notice,Pending,Empty,Pagination,DateText,Field,useLoad} from "./ui";
import {requestLabels,requestStatusLabels,type RequestCategory,type RequestStatus,type ServiceRequestView} from "@/shared/booking-center";
import {serviceBoxes,testServicingAddress,type ServiceBoxKey} from "@/shared/service-workflow";

type Box={key:ServiceBoxKey;label:[string,string];total:number;unread:number};
type Row={id:string;bookingId?:string;category:RequestCategory;status:RequestStatus;unread:boolean;version:number;updatedAt?:string;createdAt?:string;reference:string|null;kind:string;departure?:string|null;note?:string;executionSentAt?:string|null};
type Queue={box:ServiceBoxKey;rows:Row[];page:number;total:number;pageSize:number};
type Detail=ServiceRequestView&{reference:string;customer:{name:string|null;email:string|null;phone:string|null};booking:{reference:string|null;kind:string;route:string|null;departure:string|null;ticketNumber:string|null;ticketStatus:string};nuitee:{to:string;addresses:readonly {value:string;label:readonly [string,string]}[];subject:string;template:string;sentAt:string|null;executionSentAt:string|null;servicingEnabled:boolean;testAddress:string};reply:{text:string|null;at:string|null;rejectionReason:string|null};execution:{reply:{text:string;at:string;ticketId:string}|null;confirmedAt:string|null;customerConfirmationSentAt:string|null};log:{at:string;actor:string;event:string}[]};
type Unmatched={id:string;mailbox:string;email:string|null;subject:string;updatedAt:string};

export function ServiceRequestsPanel({openBooking}:{openBooking:(id:string)=>void}){
 const {t}=usePreferences(),[page,setPage]=useState(1),[box,setBox]=useState<ServiceBoxKey>("new"),[selected,setSelected]=useState<string|null>(null),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState("");
 const boxes=useLoad<{boxes:Box[];unmatched:Unmatched[]}>("admin/service-boxes");
 const q=useLoad<Queue>("admin/service-requests?page="+page+"&box="+box);
 const activeBox=serviceBoxes.find(b=>b.key===box)!;
 const refreshAll=()=>{boxes.refresh();q.refresh()};
 async function command(row:Row,action:string){
  if(busy)return;setBusy(row.id+action);setError("");
  try{await api("admin/service-command",{id:row.id,version:row.version,requestId:crypto.randomUUID(),action});refreshAll()}
  catch(e){setError((e as Error).message);refreshAll()}finally{setBusy(null)}
 }
 if(selected)return <RequestDetail key={selected} id={selected} close={()=>{setSelected(null);refreshAll()}} openBooking={openBooking} unmatched={boxes.data?.unmatched??[]}/>;
 return <Panel title={t("طلبات خدمة العملاء","Customer service requests")} action={<button className="ad-icon-btn" onClick={refreshAll} aria-label={t("تحديث","Refresh")}><RefreshCw size={18}/></button>}>
  <Notice>{t("تحديث الطلب الإداري لا يغير حجز المزود أو يسترد الأموال. تواصل مع المزود وتحقق من النتيجة قبل إغلاق الطلب.","Updating a service request does not change the provider booking or refund money. Contact the provider and verify the outcome before closing the request.")}</Notice>
  {boxes.loading&&!boxes.data?<Pending/>:boxes.error?<Notice error={boxes.error}/>:<div className="ad-service-boxes" role="tablist" aria-label={t("مربعات طلبات خدمة العملاء","Customer service boxes")}>
   {(boxes.data?.boxes??[]).map(b=><button key={b.key} type="button" role="tab" aria-selected={box===b.key} className={"ad-service-box"+(b.unread>0?" unread":"")+(box===b.key?" active":"")} onClick={()=>{setBox(b.key);setPage(1)}}>
    <strong>{b.total}</strong><span>{t(b.label[0],b.label[1])}</span><small>{b.unread>0?t(b.unread+" غير مقروء — اضغط لقائمتها",b.unread+" unread — tap for its list"):t("اضغط — يحوّلك لقائمة الطلبات","Tap — opens its request list")}</small>
   </button>)}
  </div>}
  {error&&<Notice error={error}/>}
  {q.loading?<Pending/>:q.error?<Notice error={q.error}/>:q.data?.rows.length?<><div className="ad-list">{q.data.rows.map(r=><div className="ad-list-row" key={(r as Row&{eventId?:string}).eventId??r.id}>
   <span className="ad-service-icon"><Headset size={20}/></span>
   <div><b>{t(...requestLabels[r.category])}</b>
    <small><bdi>{r.reference??r.id.slice(0,8).toUpperCase()}</bdi> · <DateText date={r.updatedAt??r.createdAt}/>{r.unread&&<> · <b className="ad-service-new">{t("جديد","New")}</b></>}</small>
    <small>{r.note??t(...requestStatusLabels[r.status])}{r.departure&&<> · <bdi>{String(r.departure).replace("T"," ").slice(0,16)}</bdi></>}</small>
   </div>
   <span className="ad-service-row-actions">
    <button className="ad-btn small" onClick={()=>setSelected(r.id)}>{t("عرض","View")}</button>
    {box==="paid-execute"&&r.executionSentAt&&<small>{t("بانتظار تأكيد التنفيذ","Awaiting execution confirmation")}</small>}
    {activeBox.action&&!(box==="paid-execute"&&r.executionSentAt)&&<button className="ad-btn small primary" disabled={busy!==null} onClick={()=>command(r,box==="new"?"send-to-nuitee":box==="nuitee-replies"?"send-price":"send-execution")}>{t(activeBox.action[0],activeBox.action[1])}</button>}
   </span>
  </div>)}</div><Pagination {...q.data} onPage={setPage}/></>:<Empty/>}
 </Panel>;
}

function Section({title,open,children}:{title:string;open?:boolean;children:React.ReactNode}){
 const [expanded,setExpanded]=useState(!!open);
 return <section className="ad-service-section">
  <button type="button" className="ad-service-section-head" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><b>{title}</b><ChevronDown size={18} className={expanded?"open":""}/></button>
  {expanded&&<div className="ad-service-section-body">{children}</div>}
 </section>;
}

function RequestDetail({id,close,openBooking,unmatched}:{id:string;close:()=>void;openBooking:(id:string)=>void;unmatched:Unmatched[]}){
 const {t}=usePreferences(),x=useLoad<Detail>("admin/service-request?id="+encodeURIComponent(id));
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[to,setTo]=useState(""),[manual,setManual]=useState(""),[subject,setSubject]=useState<string|null>(null),[template,setTemplate]=useState<string|null>(null),[replyText,setReplyText]=useState(""),[amount,setAmount]=useState(""),[currency,setCurrency]=useState("EUR"),[expiry,setExpiry]=useState("");
 const row=x.data;
 async function command(action:string,extra:Record<string,unknown>={}){
  if(!row||busy)return;setBusy(true);setError("");
  try{await api("admin/service-command",{id,version:row.version,requestId:crypto.randomUUID(),action,...extra});x.refresh()}
  catch(e){setError((e as Error).message);x.refresh()}finally{setBusy(false)}
 }
 const steps:[string,string][]=[["طلب العميل","Customer request"],["إرسال إلى نويتي","Send to Nuitee"],["رد نويتي والسعر","Nuitee reply & price"],["موافقة ودفع العميل","Customer approval & payment"],["التنفيذ والإغلاق","Execution & closure"]];
 const stepIndex=row?({NEW:0,AT_NUITEE:1,NUITEE_REPLIED:2,AT_CUSTOMER:3,PAID_EXECUTE:4,REJECTED:2,CLOSED:4} as Record<RequestStatus,number>)[row.status]:0;
 const quoteAmount=row?.quote?(row.quote.amountMinor/100).toFixed(2):"";
 return <Panel title={row?t(...requestLabels[row.category])+" — "+row.reference:t("تفاصيل الطلب","Request details")} action={<button className="ad-icon-btn" onClick={close} aria-label={t("إغلاق","Close")}><X size={20}/></button>}>
  {x.loading?<Pending/>:x.error?<Notice error={x.error}/>:row&&<>
   <ol className="ad-service-steps">{steps.map((s,i)=><li key={i} className={i<stepIndex?"done":i===stepIndex?"current":""}><i/>{t(...s)}</li>)}</ol>
   <p><span className="ad-chip amber">{t(...requestStatusLabels[row.status])}</span> <small><DateText date={row.createdAt}/></small></p>
   {error&&<Notice error={error}/>}
   <Section title={t("المعلومات ورسالة العميل","Information & customer message")} open>
    <dl className="ad-detail-grid">
     <div><dt>{t("العميل","Customer")}</dt><dd>{row.customer.name??"—"}</dd></div>
     <div><dt>{t("البريد","Email")}</dt><dd dir="ltr">{row.customer.email??"—"}</dd></div>
     <div><dt>{t("الهاتف","Phone")}</dt><dd dir="ltr">{row.customer.phone??"—"}</dd></div>
     <div><dt>{t("الرحلة","Journey")}</dt><dd>{row.booking.route??"—"}{row.booking.departure&&<> · <bdi>{String(row.booking.departure).replace("T"," ").slice(0,16)}</bdi></>}</dd></div>
     <div><dt>{t("رقم حجز نويتي","Nuitee booking reference")}</dt><dd dir="ltr">{row.booking.reference??"—"}</dd></div>
     <div><dt>{t("رقم التذكرة","Ticket number")}</dt><dd dir="ltr">{row.booking.ticketNumber??"—"}</dd></div>
    </dl>
    <Field label={t("رسالة العميل","Customer message")}><p className="nt-service-text" dir="auto">{row.message}</p></Field>
    <button className="ad-btn" onClick={()=>openBooking(row.bookingId)}>{t("فتح الحجز","Open booking")}</button>
   </Section>
   <Section title={t("إرسال الطلب إلى نويتي","Send request to Nuitee")}>
    {!row.nuitee.servicingEnabled&&<Notice>{t("إرسال طلبات نويتي معطّل حتى تأكيد نويتي الكتابي لقنوات البريد الرسمية. بريد التجربة متاح للاختيار اليدوي.","Sending to Nuitee is disabled until Nuitee confirms its official servicing channels in writing. The trial email remains available for manual selection.")}</Notice>}
    <Field label={t("إلى","To")}><select value={to||row.nuitee.to} onChange={e=>setTo(e.target.value)} disabled={row.status!=="NEW"}>
     {row.nuitee.addresses.map(a=><option key={a.value} value={a.value}>{a.value} — {t(a.label[0],a.label[1])}</option>)}
     <option value="manual">{t("إضافة بريد يدوي","Add manual email")}</option>
    </select></Field>
    {(to==="manual")&&<Field label={t("البريد اليدوي","Manual email")}><input type="email" dir="ltr" value={manual} onChange={e=>setManual(e.target.value)} placeholder="name@example.com"/></Field>}
    <Field label={t("الموضوع","Subject")}><input dir="auto" value={subject??row.nuitee.subject} onChange={e=>setSubject(e.target.value)} disabled={row.status!=="NEW"}/></Field>
    <Field label={t("نص الرسالة","Message")}><textarea rows={14} dir="ltr" value={template??row.nuitee.template} onChange={e=>setTemplate(e.target.value)} disabled={row.status!=="NEW"}/></Field>
    <button className="ad-btn primary" disabled={busy||row.status!=="NEW"||(!row.nuitee.servicingEnabled&&(to||row.nuitee.to)!==testServicingAddress)||(to==="manual"&&!manual.includes("@"))}
     onClick={()=>command("send-to-nuitee",{to:to==="manual"?manual:(to||row.nuitee.to),subject:subject??row.nuitee.subject,text:template??row.nuitee.template})}>
     {row.nuitee.sentAt?t("أُرسل إلى نويتي","Sent to Nuitee"):t("إرسال إلى نويتي","Send to Nuitee")}</button>
   </Section>
   <Section title={t("رد نويتي","Nuitee reply")}>
    {row.reply.text?<><p className="nt-service-text" dir="auto">{row.reply.text}</p>{row.reply.at&&<small><DateText date={row.reply.at}/></small>}</>:<p>{t("لم يصل رد نويتي بعد. الرد الواصل إلى بريد الدعم يرتبط بهذا الطلب برقمه في الموضوع.","No Nuitee reply yet. A reply to the support mailbox is linked to this request by its subject reference.")}</p>}
    {row.reply.rejectionReason&&<Notice error={row.reply.rejectionReason}/>}
    {row.status==="AT_NUITEE"&&<><Field label={t("تسجيل رد نويتي يدويًا","Record Nuitee reply manually")}><textarea rows={5} dir="auto" value={replyText} onChange={e=>setReplyText(e.target.value)}/></Field>
    <button className="ad-btn" disabled={busy||replyText.trim().length<1} onClick={()=>command("record-reply",{replyText:replyText.trim()})}>{t("حفظ الرد","Save reply")}</button></>}
    {unmatched.length>0&&row.status==="AT_NUITEE"&&<Field label={t("ردود غير مرتبطة","Unmatched replies")}><div className="ad-list">{unmatched.map(u=><div className="ad-list-row" key={u.id}><div><b dir="ltr">{u.email}</b><small dir="auto">{u.subject}</small></div><button className="ad-btn small" disabled={busy} onClick={()=>command("link-reply",{supportTicketId:u.id})}>{t("ربط بهذا الطلب","Link to this request")}</button></div>)}</div></Field>}
    <div className="ad-form-grid">
     <Field label={t("السعر","Price")}><input inputMode="decimal" dir="ltr" value={amount||quoteAmount} onChange={e=>setAmount(e.target.value)} placeholder="25.00"/></Field>
     <Field label={t("العملة","Currency")}><select value={currency} onChange={e=>setCurrency(e.target.value)}>{["EUR","USD","JOD"].map(c=><option key={c}>{c}</option>)}</select></Field>
     <Field label={t("مهلة السعر","Quote expiry")}><input type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)}/></Field>
    </div>
    <span className="ad-service-row-actions">
     <button className="ad-btn" disabled={busy||row.status!=="NUITEE_REPLIED"||!(amount||quoteAmount)} onClick={()=>command("save-quote",{amountMinor:Math.round(Number(amount||quoteAmount)*100),currency,quoteExpiresAt:expiry?new Date(expiry).toISOString():row.quote?.expiresAt??null})}>{t("حفظ السعر","Save price")}</button>
     <button className="ad-btn primary" disabled={busy||row.status!=="NUITEE_REPLIED"||!(amount||quoteAmount)} onClick={()=>command("send-price",{amountMinor:Math.round(Number(amount||quoteAmount)*100),currency,quoteExpiresAt:expiry?new Date(expiry).toISOString():row.quote?.expiresAt??null})}>{t("إرسال السعر إلى العميل","Send price to customer")}</button>
    </span>
    {row.status==="REJECTED"&&<button className="ad-btn" disabled={busy} onClick={()=>command("reopen")}>{t("إعادة فتح الطلب","Reopen request")}</button>}
   </Section>
   <Section title={t("السعر ودفع العميل","Price & customer payment")}>
    {row.quote?<p><b dir="ltr">{(row.quote.amountMinor/100).toFixed(2)} {row.quote.currency}</b>{row.quote.expiresAt&&<> · {t("صالح حتى","valid until")} <DateText date={row.quote.expiresAt}/></>}</p>:<p>{t("لا سعر بعد.","No price yet.")}</p>}
    <p>{t("قرار العميل","Customer decision")}: {row.customerDecision==="approved"?t("وافق","Approved"):row.customerDecision==="rejected"?t("رفض السعر","Rejected the price"):t("بانتظار العميل","Waiting for customer")}</p>
    <p>{t("حالة الدفع","Payment status")}: {row.paymentStatus==="paid"?t("دفع وتم التحقق","Paid and verified"):row.paymentStatus==="failed"?t("فشل الدفع — يستطيع العميل المحاولة من جديد","Payment failed — customer may retry"):t("لم يدفع بعد","Not paid yet")}</p>
   </Section>
   <Section title={t("التنفيذ والإغلاق","Execution & closure")}>
    <button className="ad-btn primary" disabled={busy||row.status!=="PAID_EXECUTE"||row.paymentStatus!=="paid"||!!row.nuitee.executionSentAt||(!row.nuitee.servicingEnabled&&row.nuitee.to!==testServicingAddress)} onClick={()=>command("send-execution")}>{t("إرسال أمر التنفيذ إلى نويتي","Send execution order to Nuitee")}</button>
    {row.status!=="CLOSED"&&row.status!=="PAID_EXECUTE"&&row.paymentStatus!=="pending"&&<button className="ad-btn danger" disabled={busy} onClick={()=>command("close")}>{t("إغلاق الطلب","Close request")}</button>}
    {row.nuitee.executionSentAt&&<><small><DateText date={row.nuitee.executionSentAt}/></small>
     {row.status==="PAID_EXECUTE"&&<p>{t("أُرسل أمر التنفيذ — بانتظار تأكيد نويتي","Execution order sent — awaiting Nuitee confirmation")}</p>}
     {row.execution.reply&&<><Field label={t("رد نويتي بشأن التنفيذ","Nuitee execution reply")}><p className="nt-service-text" dir="auto">{row.execution.reply.text}</p><small><DateText date={row.execution.reply.at}/></small></Field>
      {row.status==="PAID_EXECUTE"&&<><Notice>{t("راجع الرد وتأكد أن الخدمة نُفذت فعليًا، وليس مجرد استلام الطلب.","Review the reply and verify the service was actually completed, not merely acknowledged.")}</Notice><button className="ad-btn primary" disabled={busy} onClick={()=>command("confirm-execution")}>{t("تحققت من التنفيذ — أرسل التأكيد وأغلق","Execution verified — notify customer and close")}</button></>}</>}
     {row.status==="PAID_EXECUTE"&&unmatched.length>0&&<Field label={t("ربط رد التنفيذ","Link execution reply")}><div className="ad-list">{unmatched.map(u=><div className="ad-list-row" key={u.id}><div><b dir="ltr">{u.email}</b><small dir="auto">{u.subject}</small></div><button className="ad-btn small" disabled={busy} onClick={()=>command("link-reply",{supportTicketId:u.id})}>{t("ربط بهذا الطلب","Link to this request")}</button></div>)}</div></Field>}
     {row.execution.customerConfirmationSentAt&&<p>{t("أُرسل تأكيد التنفيذ للعميل","Completion confirmation sent to customer")} · <DateText date={row.execution.customerConfirmationSentAt}/></p>}
    </>}
   </Section>
   <Section title={t("السجل","Log")}>
    {row.log.length?row.log.map((l,i)=><div key={i} className="nt-admin-service-response"><small><DateText date={l.at}/></small><p dir="auto">{l.event}</p></div>):<p>{t("لا أحداث بعد.","No events yet.")}</p>}
    {row.history.map((h,i)=><div key={"h"+i} className="nt-admin-service-response"><b>{t(...requestStatusLabels[h.status])}</b> · <small><DateText date={h.at}/></small><p className="nt-service-text" dir="auto">{h.message}</p></div>)}
   </Section>
  </>}
 </Panel>;
}
