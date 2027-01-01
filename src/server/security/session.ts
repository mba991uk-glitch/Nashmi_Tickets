import { cookies } from "next/headers";
import { createHmac,randomBytes,timingSafeEqual,randomInt } from "node:crypto";
import { config } from "@/config/env";
import { AppError } from "../errors";
export const equalSecret=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)};
const equal=equalSecret;
const secret=()=>{const v=config().SESSION_SECRET;if(!v)throw new AppError("NOT_CONFIGURED",503);return v};
export function hash(value:string){return createHmac("sha256",secret()).update(value).digest("hex")}
export function sign(value:string){return Buffer.from(value).toString("base64url")+"."+hash(value)}
export function unsign(input:string|undefined){
 if(!input||input.length>4096)return null;const [encoded,sig,...rest]=input.split(".");if(!encoded||!sig||rest.length)return null;
 const value=Buffer.from(encoded,"base64url").toString();return equal(hash(value),sig)?value:null
}
// `Secure` must not depend on a single env value: a wrong APP_URL in production
// would silently downgrade every cookie, including the admin session.
const secureCookies=()=>process.env.NODE_ENV==="production"||config().APP_URL.startsWith("https://");
export const cookieOptions=(sameSite:"lax"|"strict"="lax")=>({httpOnly:true,sameSite,path:"/",secure:secureCookies()});
const opts=()=>cookieOptions();
export async function session(){
 const jar=await cookies(); let token=unsign(jar.get("nt_session")?.value);
 if(!token){token=randomBytes(32).toString("hex");jar.set("nt_session",sign(token),{...opts(),maxAge:86400*30})}
 return hash("session:"+token);
}
export async function previewAuthorized(){
 const c=config();if(c.PUBLIC_SITE_ENABLED==="true")return true;if(!c.PREVIEW_ACCESS_CODE)return c.APP_URL.startsWith("http://localhost")&&process.env.NODE_ENV!=="production";
 const value=unsign((await cookies()).get("nt_preview")?.value);return value===hash("preview:"+c.PREVIEW_ACCESS_CODE);
}
export async function authorizePreview(code:string){
 const c=config();if(!c.PREVIEW_ACCESS_CODE||!equal(hash("preview:"+code),hash("preview:"+c.PREVIEW_ACCESS_CODE)))throw new AppError("ACCESS_DENIED",403);
 (await cookies()).set("nt_preview",sign(hash("preview:"+c.PREVIEW_ACCESS_CODE)),{...opts(),maxAge:86400*7});
}
// Customer authentication uses opaque, revocable database sessions (v2).
export const customerCookieOptions=opts;
export async function rotateCustomerOwner(){const token=randomBytes(32).toString("hex"),jar=await cookies();jar.set("nt_session",sign(token),{...opts(),maxAge:86400*30});jar.set("nt_customer","",{...opts(),maxAge:0});jar.set("nt_active_booking","",{...opts(),maxAge:0});return hash("session:"+token)}
export async function grantActiveBooking(owner:string,id:string){const jar=await cookies();let items:{id:string;expires:number}[]=[];try{const p=JSON.parse(unsign(jar.get("nt_active_booking")?.value)??"null");if(p?.owner===owner&&Array.isArray(p.items))items=p.items.filter((x:any)=>typeof x.id==="string"&&x.expires>Date.now()&&x.id!==id).slice(0,4)}catch{}items.unshift({id,expires:Date.now()+86400000});jar.set("nt_active_booking",sign(JSON.stringify({owner,items})),{...opts(),maxAge:86400})}
export async function activeBookingAllowed(owner:string,id:string){try{const p=JSON.parse(unsign((await cookies()).get("nt_active_booking")?.value)??"null");return p?.owner===owner&&Array.isArray(p.items)&&p.items.some((x:any)=>x.id===id&&x.expires>Date.now())}catch{return false}}
export function createOtp(){return randomInt(100000,1000000).toString()}
async function key(){const v=config().PII_ENCRYPTION_KEY;if(!v)throw new AppError("NOT_CONFIGURED",503);const bytes=new Uint8Array(Buffer.from(v,"hex"));return crypto.subtle.importKey("raw",bytes,{name:"AES-GCM"},false,["encrypt","decrypt"])}
// Portable Web Crypto works on Node and Workers. The envelope retains the original
// IV + authentication tag + ciphertext format for previously encrypted records.
export async function seal(value:unknown){
 const iv=crypto.getRandomValues(new Uint8Array(12));const plaintext=new TextEncoder().encode(JSON.stringify(value));
 const encrypted=Buffer.from(await crypto.subtle.encrypt({name:"AES-GCM",iv,tagLength:128},await key(),plaintext));
 return Buffer.concat([iv,encrypted.subarray(-16),encrypted.subarray(0,-16)]).toString("base64url");
}
export async function unseal<T>(value:string):Promise<T>{
 const raw=Buffer.from(value,"base64url");
 if(raw.length<29)throw new Error("INVALID_ENVELOPE");
 const iv=new Uint8Array(raw.subarray(0,12));
 const encrypted=new Uint8Array(Buffer.concat([raw.subarray(28),raw.subarray(12,28)]));
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv,tagLength:128},await key(),encrypted);
 return JSON.parse(new TextDecoder().decode(plain));
}
export function checkOrigin(req:Request){
 const origin=req.headers.get("origin"),c=config(),allowed=new URL(c.APP_URL);
 if(!origin)throw new AppError("ACCESS_DENIED",403);
 let incoming:URL;try{incoming=new URL(origin)}catch{throw new AppError("ACCESS_DENIED",403)}
 const host=req.headers.get("host")??new URL(req.url).host;
 if(["localhost","127.0.0.1"].includes(allowed.hostname)){
  if(incoming.host===host&&["localhost","127.0.0.1"].includes(incoming.hostname)&&["http:","https:"].includes(incoming.protocol))return;
  if(origin===new URL(req.url).origin&&["localhost","127.0.0.1"].includes(incoming.hostname))return;
 }else{
  const origins=new Set([allowed.origin,...(c.ADDITIONAL_APP_ORIGINS??"").split(",").map(x=>x.trim()).filter(x=>x.startsWith("https://"))]);
  if(origins.has(origin)&&incoming.host===host&&origin===incoming.origin)return;
 }
 throw new AppError("ACCESS_DENIED",403);
}
