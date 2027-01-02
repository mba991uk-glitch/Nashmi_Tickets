import {isIP} from "node:net";
import {travelDocument,documentResponse} from "@/server/documents/service";
import {customerServiceDetails,createServiceRequest,customerDecision,customerDecisionSchema,createServiceRequestSchema} from "@/server/booking/service-requests";
import {hotelInvoice} from "@/server/booking/hotel-invoice";
import {customerIdentity,signupStart,signupConfirm,loginCustomer,resetStart,resetFinish,changePassword,logoutCustomer,getCustomerProfile,saveCustomerProfile,emailChangeStart,emailChangeVerify,emailChangeConfirm} from "@/server/security/accounts";
import {withConfirmationEmail,withBookingConfirmationEmail} from "@/server/email/confirmation-status";
import {privateCheckin} from "@/server/booking/provider-updates";
import {cancellationWebhook} from "@/server/booking/webhook";
import {boundedBody} from "@/server/booking/webhook-auth";
import {z} from "zod";
import {selectionSchema} from "@/server/booking/ancillaries";
import {searchSchema,checkoutSchema} from "@/server/providers/nuitee/validation";
import {search} from "@/server/providers/nuitee/search";
import {airports,countries,cities} from "@/server/providers/nuitee/destinations";
import {AppError,errorResponse} from "@/server/errors";
import {authorizePreview,previewAuthorized,session,checkOrigin,hash,grantActiveBooking,activeBookingAllowed} from "@/server/security/session";
import {limit} from "@/server/security/rate-limit";
import {exchangeRates} from "@/server/pricing/fx";
import {prebook,paymentSession,finalize,listBookings,hideCustomerBooking,ownedBooking,publicBooking,verifyOffer,cancelQuote,cancel,refresh,reconcile,getExtras,updateExtras,confirmExtras,reopenExtras} from "@/server/booking/service";
import {requestCode,verifyCode} from "@/server/security/customer";
import {config} from "@/config/env";
import {adminRoute} from "@/server/admin/routes";
import {publicSettings} from "@/server/admin/settings";
import {db} from "@/database/db";
import {bookings} from "@/database/schema";
import {eq} from "drizzle-orm";
export const dynamic="force-dynamic";
const ok=(payload:unknown)=>Response.json(payload,{headers:{"Cache-Control":"no-store"}});
const id=z.uuid();
async function input(req:Request){const text=(await boundedBody(req,100_000)).toString("utf8");try{return JSON.parse(text)}catch{throw new AppError("INVALID_INPUT")}}
function parse<T>(schema:z.ZodType<T>,raw:unknown){const result=schema.safeParse(raw);if(!result.success)throw new AppError("INVALID_INPUT");return result.data}
async function dispatch(req:Request,context:{params:Promise<{path:string[]}>}){
 try{
  const path=(await context.params).path.join("/");const m=req.method;
  const address=req.headers.get("cf-connecting-ip");
  const ip=address&&isIP(address)?address:null;
  if(path==="nuitee-webhook"&&m==="POST")return ok(await cancellationWebhook(req));
  if(m==="POST")checkOrigin(req);
  if(path==="access"&&m==="POST"){const body=parse(z.object({code:z.string().min(1).max(200)}),await input(req));await limit("access:"+(ip??"local"),10,300);await limit("access:global",60,300);await authorizePreview(body.code);return ok({ok:true})}
  if(!await previewAuthorized())throw new AppError("ACCESS_DENIED",403);
  const owner=await session();const customer=await customerIdentity(owner);
  // Keep the paid-operation ceilings, but don't let anonymous browsing exhaust
  // the quota used to finish an existing reservation or access customer/admin data.
  const caller=customer?"customer:"+customer.emailHash:ip??"unknown";
  const publicDiscovery=["public-settings","status","rates","airports","countries","cities","search","verify","checkout"].includes(path);
  const authRoute=path.startsWith("account/")||path==="otp"||path==="otp-verify";
  const budget=async(name:string,perCaller:number,total:number,seconds:number,reserve=false)=>{
   await limit(name+":"+caller,perCaller,seconds);
   // Reserve one fifth of the unchanged provider ceiling for verified customers.
   if(reserve&&!customer)await limit(name+":guest",Math.floor(total*0.8),seconds);
   await limit(name+":global",total,seconds);
  };
  if(publicDiscovery){
   await budget("api",100,3000,60,true);
   if(ip&&!customer){await limit("public-ip:"+ip,180,60);if(path==="search")await limit("public-search-ip:"+ip,24,60)}
  }else{
   // Protected booking routes still enforce ownership below. Separate budgets
   // keep a search flood from blocking payment, finalization or sign-in.
   await limit((path.startsWith("admin/")?"api-admin:":authRoute?"api-auth:":"api-protected:")+caller,100,60);
  }
  async function scope(bookingId:string,legacy=false){
   if(customer?.mode==="account")return customer.emailHash;
   if(await activeBookingAllowed(owner,bookingId))return undefined;
   if(customer)return customer.emailHash;
   if(legacy){const b=await ownedBooking(bookingId,owner);if(b.createdAt.getTime()>Date.now()-86400000&&["AWAITING_CUSTOMER","VERIFYING","PAYMENT_REVIEW"].includes(b.paymentStatus)){await grantActiveBooking(owner,bookingId);return undefined}}
   throw new AppError("AUTH_REQUIRED",401)
  }
  const email=z.string().trim().max(254).email().transform(s=>s.toLowerCase()),password=z.string().min(1).max(512),language=z.enum(["ar","en"]),code=z.string().regex(/^\d{6}$/);
  if(m==="POST"&&authRoute){await limit("customer-auth:"+caller,12,300);if(ip&&!customer)await limit("customer-auth-ip:"+ip,30,300);if(["account/signup-start","account/reset-start","otp"].includes(path))await limit("customer-auth-send:global",400,300);else if(["account/login","account/signup-confirm","account/reset-finish","otp-verify"].includes(path))await limit("customer-auth-verify:global",400,300)}
  const optText=(max:number)=>z.string().trim().max(max).optional().transform(v=>v||undefined);
  const dateText=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v}).optional();
  const profileSchema=z.object({firstName:optText(80),lastName:optText(80),birthday:dateText,phone:z.string().trim().regex(/^\+[\d\s()-]{7,20}$/).optional().or(z.literal("").transform(()=>undefined)),gender:z.enum(["M","F"]).optional().or(z.literal("").transform(()=>undefined)),passportNumber:z.string().trim().regex(/^[A-Za-z0-9]{4,24}$/).optional().or(z.literal("").transform(()=>undefined)),passportExpiry:dateText,nationality:z.string().regex(/^[A-Z]{2}$/).optional().or(z.literal("").transform(()=>undefined)),passportIssueCountry:z.string().regex(/^[A-Z]{2}$/).optional().or(z.literal("").transform(()=>undefined))}).strict();
  if(path==="account/status"&&m==="GET")return ok({mode:customer?.mode??"guest",email:customer?.email,...(customer?.mode==="account"?{profile:await getCustomerProfile(customer)}:{})});
  if(path==="account/profile"&&m==="POST"){if(customer?.mode!=="account")throw new AppError("AUTH_REQUIRED",401);await saveCustomerProfile(customer,parse(profileSchema,await input(req)));return ok({ok:true})}
  if(path==="account/email-change-start"&&m==="POST"){if(customer?.mode!=="account")throw new AppError("AUTH_REQUIRED",401);const b=parse(z.object({email,language}),await input(req));await emailChangeStart(customer,b.email,b.language);return ok({ok:true})}
  if(path==="account/email-change-verify"&&m==="POST"){if(customer?.mode!=="account")throw new AppError("AUTH_REQUIRED",401);const b=parse(z.object({code,language}),await input(req));await emailChangeVerify(customer,b.code,b.language);return ok({ok:true})}
  if(path==="account/email-change-confirm"&&m==="POST"){const b=parse(z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}),await input(req));await emailChangeConfirm(b.token);return ok({ok:true})}
  if(path==="account/signup-start"&&m==="POST"){const b=parse(z.object({email,password,language}),await input(req));await signupStart(b.email,b.password,b.language);return ok({ok:true})}
  if(path==="account/signup-confirm"&&m==="POST"){const b=parse(z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}),await input(req));await signupConfirm(b.token);return ok({ok:true})}
  if(path==="account/login"&&m==="POST"){const b=parse(z.object({email,password}),await input(req));await loginCustomer(b.email,b.password);return ok({ok:true})}
  if(path==="account/reset-start"&&m==="POST"){const b=parse(z.object({email,language}),await input(req));await resetStart(b.email,b.language);return ok({ok:true})}
  if(path==="account/reset-finish"&&m==="POST"){const b=parse(z.object({token:z.string().regex(/^[a-f0-9]{64}$/),password}),await input(req));await resetFinish(b.token,b.password);return ok({ok:true})}
  if(path==="account/change-password"&&m==="POST"){if(!customer)throw new AppError("AUTH_REQUIRED",401);const b=parse(z.object({current:password,password}),await input(req));await changePassword(customer,b.current,b.password);return ok({ok:true})}
  if(path==="account/logout"&&m==="POST"){await logoutCustomer();return ok({ok:true})}
  if(path.startsWith("admin/"))return await adminRoute(req,path,owner);
  if(path==="public-settings"&&m==="GET")return ok(await publicSettings());
  if(path==="status"&&m==="GET"){const c=config(),s=await publicSettings();return ok({flights:s.flights,hotels:s.hotels,adventures:false,email:!!(c.RESEND_API_KEY&&c.EMAIL_FROM)})}
  if(path==="rates"&&m==="GET"){const r=await exchangeRates();return ok({rates:r.rates,updated:r.updated})}
  if(path==="airports"&&m==="GET"){await limit("airport:"+caller,35,60);const q=parse(z.string().trim().min(2).max(60),new URL(req.url).searchParams.get("q"));return ok({airports:await airports(q)})}
  if(path==="countries"&&m==="GET"){await limit("countries:"+caller,10,60);return ok({countries:await countries()})}
  if(path==="cities"&&m==="GET"){await limit("cities:"+caller,20,60);const country=parse(z.string().regex(/^[A-Z]{2}$/),new URL(req.url).searchParams.get("country"));return ok({cities:await cities(country)})}
  if(path==="search"&&m==="POST"){const query=parse(searchSchema,await input(req));await budget("search",8,240,60,true);const {offers,hotelPage}=await search(query,owner);return ok({offers,hotelPage})}
  if(path==="verify"&&m==="POST"){const {offerToken}=parse(z.object({offerToken:z.string().max(20000)}),await input(req));await budget("verify",20,600,60,true);return ok(await verifyOffer(offerToken,owner))}
  if(path==="checkout"&&m==="POST"){const body=parse(checkoutSchema,await input(req));if(customer&&hash("email:"+body.contact.email.trim().toLowerCase())!==customer.emailHash)throw new AppError("ACCOUNT_EMAIL_REQUIRED",403);await budget("checkout",5,120,300,true);const result=await prebook(body,owner);await grantActiveBooking(owner,result.booking.id);return ok(result)}
  if(path==="flight-extras"&&m==="POST"){const {bookingId}=parse(z.object({bookingId:id}),await input(req));return ok(await getExtras(bookingId,owner,await scope(bookingId)))}
  if(path==="flight-extras-update"&&m==="POST"){await limit("extras:"+caller,8,300);const b=parse(z.object({bookingId:id,version:z.number().int().nonnegative(),selected:selectionSchema}),await input(req));return ok(await updateExtras(b.bookingId,owner,b.version,b.selected,await scope(b.bookingId)))}
  if(path==="flight-extras-confirm"&&m==="POST"){const b=parse(z.object({bookingId:id,version:z.number().int().nonnegative()}),await input(req));return ok(await confirmExtras(b.bookingId,owner,b.version,await scope(b.bookingId)))}
  if(path==="flight-extras-reopen"&&m==="POST"){const {bookingId,revision}=parse(z.object({bookingId:id,revision:z.string().length(64)}),await input(req));return ok(await reopenExtras(bookingId,owner,revision,await scope(bookingId)))}
  if(path==="payment"&&m==="POST"){const {bookingId,revision}=parse(z.object({bookingId:id,revision:z.string().length(64)}),await input(req));return ok(await paymentSession(bookingId,owner,revision,await scope(bookingId)))}
  if(path==="finalize"&&m==="POST"){const {bookingId}=parse(z.object({bookingId:id}),await input(req));return ok(await withBookingConfirmationEmail(await finalize(bookingId,owner,await scope(bookingId,true))))}
  if(path==="bookings"&&m==="GET")return ok({bookings:await withConfirmationEmail(await listBookings(owner,customer?.emailHash))});
  if(path==="booking-hide"&&m==="POST"){if(!customer)throw new AppError("AUTH_REQUIRED",401);const {bookingId}=parse(z.object({bookingId:id}),await input(req));await hideCustomerBooking(bookingId,customer.emailHash);return ok({ok:true})}
  if(path==="booking-document"&&m==="GET"){if(!customer)throw new AppError("AUTH_REQUIRED",401);await limit("booking-document:"+customer.emailHash,8,60);const query=new URL(req.url).searchParams,bookingId=parse(id,query.get("id")),kind=parse(z.enum(["flight-confirmation","flight-ticket","hotel-voucher"]),query.get("kind"));return documentResponse(await travelDocument(await ownedBooking(bookingId,owner,customer.emailHash),kind),kind)}
  if(path==="hotel-invoice"&&m==="GET"){await limit("hotel-invoice:"+caller,6,60);const bookingId=parse(id,new URL(req.url).searchParams.get("id"));return await hotelInvoice(await ownedBooking(bookingId,owner,await scope(bookingId)))}
  // Service centre requires a verified email, never the temporary guest checkout grant.
  if(path==="booking-service"&&m==="GET"){if(!customer)throw new AppError("AUTH_REQUIRED",401);await limit("service-read:"+customer.emailHash,20,60);return ok(await customerServiceDetails(parse(id,new URL(req.url).searchParams.get("id")),customer.emailHash))}
  if(path==="booking-service"&&m==="POST"){if(!customer)throw new AppError("AUTH_REQUIRED",401);await limit("service-create:"+customer.emailHash,6,300);return ok(await createServiceRequest(parse(createServiceRequestSchema,await input(req)),customer.emailHash))}
  if(path==="booking-service-decision"&&m==="POST"){if(!customer)throw new AppError("AUTH_REQUIRED",401);await limit("service-decision:"+customer.emailHash,10,300);return ok(await customerDecision(parse(customerDecisionSchema,await input(req)),customer.emailHash))}
  if(path==="booking-checkin"&&m==="GET"){const bookingId=parse(id,new URL(req.url).searchParams.get("id"));return ok(await privateCheckin(await ownedBooking(bookingId,owner,await scope(bookingId))))}
  if(path==="booking"&&m==="GET"){const bookingId=parse(id,new URL(req.url).searchParams.get("id"));return ok(await withBookingConfirmationEmail(publicBooking(await ownedBooking(bookingId,owner,await scope(bookingId)))))}
  if(path==="refresh"&&m==="POST"){const {bookingId}=parse(z.object({bookingId:id}),await input(req));return ok(await withBookingConfirmationEmail(await refresh(bookingId,owner,await scope(bookingId))))}
  if(path==="cancel-quote"&&m==="POST"){const {bookingId}=parse(z.object({bookingId:id}),await input(req));return ok(await cancelQuote(bookingId,owner,await scope(bookingId)))}
  if(path==="cancel"&&m==="POST"){const {bookingId,token}=parse(z.object({bookingId:id,token:z.uuid(),confirm:z.literal(true)}),await input(req));return ok(await cancel(bookingId,token,owner,await scope(bookingId)))}
  if(path==="otp"&&m==="POST"){await budget("otp",3,60,300);const b=parse(z.object({email:email,language:z.enum(["ar","en"])}),await input(req));await requestCode(b.email,b.language);return ok({ok:true})}
  if(path==="otp-verify"&&m==="POST"){await budget("otp-verify",10,600,300);const b=parse(z.object({email:email,code:z.string().regex(/^\d{6}$/)}),await input(req));await verifyCode(b.email,b.code);return ok({ok:true})}
  throw new AppError("NOT_FOUND",404)
 }catch(error){return errorResponse(error)}
}
export const GET=dispatch;
export const POST=dispatch;

