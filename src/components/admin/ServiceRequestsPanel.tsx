"use client";
import {useState} from "react";
import {RefreshCw,Headset,X} from "lucide-react";
import {usePreferences} from "../Preferences";
import {api} from "../api";
import {Panel,Notice,Pending,Empty,Pagination,DateText,Field,useLoad} from "./ui";
import {requestStatuses,requestLabels,requestStatusLabels,allowedStatusChange,type ServiceRequestView,type RequestCategory,type RequestStatus} from "@/shared/booking-center";

type Queue={rows:{id:string;bookingId:string;category:RequestCategory;status:RequestStatus;updatedAt:string;reference:string|null;kind:string}[];page:number;total:number;pageSize:number};
export function ServiceRequestsPanel({openBooking}:{openBooking:(id:string)=>void}){
 const {t}=usePreferences(),[page,setPage]=useState(1),[status,setStatus]=useState(""),[selected,setSelected]=useState<string|null>(null);
 const q=useLoad<Queue>("admin/service-requests?page="+page+(status?"&status="+status:""));
 return <><Panel title={t("طلبات خدمة العملاء","Customer service requests")} action={<button className="ad-icon-btn" onClick={q.refresh} aria-label={t("تحديث","Refresh")}><RefreshCw size={18}/></button>}>
  <Notice>{t("تحديث الطلب الإداري لا يغير حجز المزود أو يسترد الأموال. تواصل مع المزود وتحقق من النتيجة قبل إغلاق الطلب.","Updating a service request does not change the provider booking or refund money. Contact the provider and verify the outcome before closing the request.")}</Notice>
  <Field label={t("حالة الطلب","Request status")}><select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);setSelected(null)}}><option value="">{t("جميع الحالات","All statuses")}</option>{requestStatuses.map(s=><option key={s} value={s}>{t(...requestStatusLabels[s])}</option>)}</select></Field>
  {q.loading?<Pending/>:q.error?<Notice error={q.error}/>:q.data?.rows.length?<><div className="ad-list">{q.data.rows.map(r=><div className="ad-list-row" key={r.id}><span className="ad-service-icon"><Headset size={20}/></span><div><b>{t(...requestLabels[r.category])}</b><small><bdi>{r.reference??r.bookingId.slice(0,8)}</bdi> · <DateText date={r.updatedAt}/></small><small>{t(...requestStatusLabels[r.status])}</small></div><button className="ad-btn small" onClick={()=>setSelected(r.id)}>{t("عرض","View")}</button></div>)}</div><Pagination {...q.data} onPage={setPage}/></>:<Empty/>}
 </Panel>{selected&&<RequestDetail key={selected} id={selected} close={()=>setSelected(null)} openBooking={openBooking} refreshed={q.refresh}/>}</>
}
function RequestDetail({id,close,openBooking,refreshed}:{id:string;close:()=>void;openBooking:(id:string)=>void;refreshed:()=>void}){
 const {t}=usePreferences(),x=useLoad<ServiceRequestView>("admin/service-request?id="+encodeURIComponent(id)),[next,setNext]=useState<RequestStatus|"">(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const row=x.data,choices=row?requestStatuses.filter(s=>allowedStatusChange(row.status,s)):[];
 const chosen=choices.includes(next as RequestStatus)?next:choices[0];
 async function update(e:React.FormEvent){e.preventDefault();if(!row||!chosen||busy)return;setBusy(true);setError("");try{await api("admin/service-request",{id,version:row.version,status:chosen,message:message.trim()});setMessage("");setNext("");x.refresh();refreshed()}catch(e){setError((e as Error).message);if((e as Error).message==="VERSION_CONFLICT")x.refresh()}finally{setBusy(false)}}
 return <Panel title={t("تفاصيل الطلب","Request details")} action={<button className="ad-icon-btn" onClick={close} aria-label={t("إغلاق","Close")}><X size={20}/></button>}>
  {x.loading?<Pending/>:x.error?<Notice error={x.error}/>:row&&<><h3>{t(...requestLabels[row.category])} · {t(...requestStatusLabels[row.status])}</h3><small><bdi>#{row.id.slice(0,8).toUpperCase()}</bdi> · <DateText date={row.createdAt}/></small><p className="nt-service-text" dir="auto">{row.message}</p><button className="ad-btn" onClick={()=>openBooking(row.bookingId)}>{t("فتح الحجز","Open booking")}</button>
   {row.history.map((h,i)=><div className="nt-admin-service-response" key={i}><b>{t(...requestStatusLabels[h.status])}</b> · <DateText date={h.at}/><p className="nt-service-text" dir="auto">{h.message}</p></div>)}
   {choices.length>0&&<form className="ad-form-grid" onSubmit={update}><Field label={t("الحالة الجديدة","New status")}><select value={chosen} onChange={e=>setNext(e.target.value as RequestStatus)}>{choices.map(s=><option key={s} value={s}>{t(...requestStatusLabels[s])}</option>)}</select></Field><Field label={t("الرد الظاهر للعميل","Customer-visible response")}><textarea rows={4} minLength={3} maxLength={1200} required value={message} onChange={e=>setMessage(e.target.value)}/></Field><button className="ad-btn primary" disabled={busy||message.trim().length<3}>{t("حفظ التحديث","Save update")}</button></form>}
  </>}{error&&<Notice error={error}/>}
 </Panel>
}
