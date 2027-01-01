import {randomBytes,scrypt,timingSafeEqual} from "node:crypto";
import {AppError} from "../errors";
// OWASP scrypt alternative: 16 MiB, r=8, p=5. Native Argon2 is not supported by Workers.
const options={N:16384,r:8,p:5,maxmem:32*1024*1024};
const derive=(password:string,salt:Buffer)=>new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,32,options,(err,key)=>err?reject(err):resolve(key)));
const prefix="scrypt-v1";
export function validatePassword(password:string){if([...password].length<8||Buffer.byteLength(password,"utf8")>512||/^\s+$/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[\p{P}\p{S}]/u.test(password))throw new AppError("WEAK_PASSWORD");}
async function encodePasswordHash(password:string){const salt=randomBytes(16),key=await derive(password,salt);return [prefix,salt.toString("hex"),key.toString("hex")].join("$")}
export async function makePasswordHash(password:string){validatePassword(password);return encodePasswordHash(password)}
export function validateAdminAccess(access:string){if(/^\d{4,200}$/.test(access))return;if(access.length<20||access.length>200)throw new AppError("ADMIN_ACCESS_WEAK");validatePassword(access)}
export async function makeAdminAccessHash(access:string){validateAdminAccess(access);return encodePasswordHash(access)}
const dummy=prefix+"$"+"0".repeat(32)+"$"+"0".repeat(64);
export async function verifyPassword(password:string,encoded?:string|null){if(Buffer.byteLength(password,"utf8")>512||!password)return false;const valid=typeof encoded==="string"&&/^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(encoded);const [,salt,key]=(valid?encoded:dummy)!.split("$");const actual=await derive(password,Buffer.from(salt,"hex"));return !!valid&&timingSafeEqual(actual,Buffer.from(key,"hex"))}
