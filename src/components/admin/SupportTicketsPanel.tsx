"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,Mail,Paperclip,RefreshCw,Send} from "lucide-react";
import {api} from "../api";
import {usePreferences} from "../Preferences";
import {DateText,Empty,Field,Notice,Pagination,Panel,Pending,useLoad} from "./ui";
type Ticket={id:string;unread:boolean;email:string|null;subject:string;mailbox:string;status:"OPEN"|"WAITING"|"CLOSED";updatedAt:string};
type Attachment={index:number;filename:string|null;size:number;mimeType:string};
type Message={id:string;direction:"IN"|"OUT";status:string;createdAt:string;from:string|null;to:string|null;subject:string;text:string;attachments:Attachment[];truncated?:boolean;parseError?:boolean;hasOriginal:boolean};
type Detail=Ticket&{messages:Message[];page:number;pageSize:number;total:number};
type TicketPage={rows:Ticket[];page:number;pageSize:number;total:number};
export function SupportTicketsPanel(){
 const {t}=usePreferences(),[status,setStatus]=useState(""),[mailbox,setMailbox]=useState(""),[page,setPage]=useState(1),[selected,setSelected]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const query=new URLSearchParams({page:String(page),...(status?{status}:{}),...(mailbox?{mailbox}:{})}),list=useLoad<TicketPage>("admin/support-tickets?"+query);
 useEffect(()=>{const timer=setInterval(list.refresh,30000);return()=>clearInterval(timer)},[]);
 const statusLabel=(s:string)=>s==="OPEN"?t("مفتوحة","Open"):s==="WAITING"?t("بانتظار العميل","Waiting for customer"):t("مغلقة","Closed");
 async function sync(){setBusy(true);setError("");try{await api("admin/support-sync",{});list.refresh()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 if(selected)return <TicketView key={selected} id={selected} close={()=>{setSelected(null);list.refresh()}}/>;
 return <Panel title={t("تذاكر البريد الوارد","Email support tickets")} action={<button className="ad-btn small" onClick={sync} disabled={busy}><RefreshCw size={16}/>{t("مزامنة البريد","Sync mail")}</button>}>
 <div className="ad-support-filters"><Field label={t("الحالة","Status")}><select value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">{t("الكل","All")}</option>{["OPEN","WAITING","CLOSED"].map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></Field><Field label={t("البريد","Mailbox")}><select value={mailbox} onChange={e=>{setMailbox(e.target.value);setPage(1)}}><option value="">{t("الكل","All")}</option>{["support","booking","info"].map(s=><option key={s} value={s+"@nashmitickets.com"}>{s}@nashmitickets.com</option>)}</select></Field></div>
 {error&&<Notice error={error}/>}
 {list.error?<Notice error={list.error}/>:list.loading&&!list.data?<Pending/>:!list.data?.rows.length?<Empty/>:<><div className="ad-support-list">{list.data.rows.map(r=><button type="button" className={"ad-support-row"+(r.unread?" unread":"")} key={r.id} onClick={()=>setSelected(r.id)}><Mail size={21}/><span><b>{r.subject}{r.unread&&<span className="ad-support-unread">{t("جديد","New")}</span>}</b><small dir="ltr">{r.email??"—"}</small><small dir="ltr">{r.mailbox}</small></span><span className="ad-support-state"><b className={"ad-chip "+(r.status==="CLOSED"?"green":"amber")}>{statusLabel(r.status)}</b><small><DateText date={r.updatedAt}/></small></span></button>)}</div><Pagination page={page} total={list.data.total} pageSize={list.data.pageSize} onPage={setPage}/></>}
 </Panel>
}
function TicketView({id,close}:{id:string;close:()=>void}){
 const {t}=usePreferences(),[page,setPage]=useState(1),[text,setText]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState(""),retryId=useRef<string|null>(null),detail=useLoad<Detail>("admin/support-ticket?id="+encodeURIComponent(id)+"&page="+page);
 const data=detail.data;
 useEffect(()=>{const timer=setInterval(detail.refresh,30000);return()=>clearInterval(timer)},[]);
 async function reply(e:React.FormEvent){e.preventDefault();if(!text.trim()||busy)return;setBusy(true);setError("");setResult("");const requestId=retryId.current??crypto.randomUUID();retryId.current=requestId;
 try{const r=await api<{status:string}>("admin/support-reply",{ticketId:id,requestId,text});setResult(r.status==="SENT"?t("قبل Resend الرسالة للإرسال","Email accepted by Resend"):t("تم حفظ الرد وسيُعاد إرسالُه تلقائيًا أو يراجع عند تعذر التأكيد","Reply saved; pending delivery or review"));retryId.current=null;setText("");setPage(1);detail.refresh()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function status(next:string){setBusy(true);setError("");try{await api("admin/support-status",{id,status:next});detail.refresh()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const stateLabel=(s:string)=>({RECEIVED:t("واردة","Received"),SENT:t("أُرسلت","Sent"),SENDING:t("جارٍ الإرسال","Sending"),NEEDS_RETRY:t("بانتظار الإرسال","Pending send"),DELIVERY_REVIEW:t("تحتاج مراجعة التسليم","Delivery review")}[s]??s);
 const download=(message:string,index?:number)=>"/api/admin/support-attachment?ticketId="+encodeURIComponent(id)+"&messageId="+encodeURIComponent(message)+(index===undefined?"":"&index="+index);
 return <><button className="ad-btn" onClick={close}><ArrowLeft size={17}/>{t("جميع التذاكر","All tickets")}</button>
 {detail.error?<Notice error={detail.error}/>:!data?<Pending/>:<Panel title={data.subject} action={<button className="ad-btn small" onClick={detail.refresh}><RefreshCw size={16}/></button>}>
 <div className="ad-support-heading"><div><b dir="ltr">{data.email??"—"}</b><small dir="ltr">{data.mailbox}</small><small dir="ltr">NT-{id}</small></div><Field label={t("حالة التذكرة","Ticket status")}><select value={data.status} disabled={busy} onChange={e=>status(e.target.value)}><option value="OPEN">{t("مفتوحة","Open")}</option><option value="WAITING">{t("بانتظار العميل","Waiting for customer")}</option><option value="CLOSED">{t("مغلقة","Closed")}</option></select></Field></div>
 <div className="ad-support-thread">{data.messages.map(m=><article key={m.id} className={"ad-support-message "+(m.direction==="OUT"?"outgoing":"incoming")}><div className="ad-support-message-head"><b dir="ltr">{m.from??"—"}</b><span>{stateLabel(m.status)} · <DateText date={m.createdAt}/></span></div><div className="ad-support-body">{m.text||t("لا يوجد نص قابل للعرض","No displayable text")}</div>{(m.truncated||m.parseError)&&<small>{t("للاطلاع على الرسالة الكاملة نزّل الأصل.","Download the original for the complete message.")}</small>}{m.attachments.map(a=><a key={a.index} className="ad-support-attachment" href={download(m.id,a.index)} download><Paperclip size={15}/>{a.filename??t("مرفق","Attachment")} · {Math.ceil(a.size/1024)} KB</a>)}{m.hasOriginal&&<a className="ad-support-attachment" href={download(m.id)} download><Mail size={15}/>{t("الرسالة الأصلية","Original email")}</a>}</article>)}</div>
 <Pagination page={page} total={data.total} pageSize={data.pageSize} onPage={setPage}/>
 {error&&<Notice error={error}/>} {result&&<Notice>{result}</Notice>}
 {data.email&&<form className="ad-support-reply" onSubmit={reply}><Field label={t("الرد من","Reply from")}><span dir="ltr">{data.mailbox}</span></Field><Field label={t("نص الرد","Reply message")}><textarea rows={5} value={text} maxLength={20000} required disabled={busy||retryId.current!==null} onChange={e=>setText(e.target.value)}/></Field><button className="ad-btn primary" type="submit" disabled={busy||!text.trim()}><Send size={17}/>{busy?t("جارٍ الإرسال","Sending…"):retryId.current?t("متابعة الرد المحفوظ","Retry saved reply"):t("إرسال الرد","Send reply")}</button></form>}
 </Panel>}</>
}
