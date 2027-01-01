import {config} from "@/config/env";
import {AppError} from "../errors";
const MAX_PDF=10*1024*1024;
type InvoiceBooking={id:string;kind:string;status:string;paymentStatus:string;providerId:string|null};
export async function hotelInvoice(b:InvoiceBooking):Promise<Response>{
 // The caller must enforce existing ownership scope before passing the record.
 if(b.kind!=="hotels"||b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||!b.providerId||!/^[A-Za-z0-9_-]{1,150}$/.test(b.providerId))throw new AppError("INVOICE_UNAVAILABLE",409);
 const key=config().NUITEE_API_KEY;
 if(!key)throw new AppError("INVOICE_UNAVAILABLE",503);
 const url=new URL("https://api.wlbl.cloud/v1/invoices/"+encodeURIComponent(b.providerId));
 // This endpoint accepts the key only as the documented `key` query parameter: a request
 // with the same key in an `X-API-Key` header answers "Project not found" (verified against
 // the live service), so tickets/invoices break without it. Mitigations kept here: the URL
 // is never logged, redirects fail closed, and nothing is cached.
 url.searchParams.set("attachment","");url.searchParams.set("key",key);
 let r:Response;
 try{r=await fetch(url,{headers:{accept:"application/pdf"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)})}catch{throw new AppError("INVOICE_UNAVAILABLE",503)}
 const mime=r.headers.get("content-type")?.split(";")[0].trim();
 if(!r.ok||!["application/pdf","application/octet-stream"].includes(mime??"")||Number(r.headers.get("content-length"))>MAX_PDF||!r.body)throw new AppError("INVOICE_UNAVAILABLE",409);
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_PDF){await reader.cancel();throw new AppError("INVOICE_UNAVAILABLE",409)}chunks.push(value)}}
 catch{throw new AppError("INVOICE_UNAVAILABLE",409)}finally{reader.releaseLock()}
 const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
 if(total<8||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw new AppError("INVOICE_UNAVAILABLE",409);
 return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="Nashmi-hotel-invoice.pdf"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Referrer-Policy":"no-referrer"}});
}
