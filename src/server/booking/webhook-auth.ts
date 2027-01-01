import {createHash,timingSafeEqual} from "node:crypto";
import {AppError} from "../errors";

export function equalSecret(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
// Nuitée calls this HMAC verification, but its documented wire algorithm is
// SHA-512(raw bytes || shared secret || timestamp), NOT createHmac().
export function validSignature(raw:Uint8Array,headers:Headers,secret:string,now=Date.now(),maxAge=300){
 const timestamp=headers.get("x-request-timestamp")??"",signature=headers.get("x-request-signature")??"";
 if(!/^\d{10}$/.test(timestamp)||!/^[a-f0-9]{128}$/.test(signature))return false;
 const age=now/1000-Number(timestamp);
 if(age < -300 || age > maxAge)return false;
 return equalSecret(createHash("sha512").update(raw).update(secret+timestamp).digest("hex"),signature);
}
export async function boundedBody(req:Request,max=100000){
 const reader=req.body?.getReader();if(!reader)throw new AppError("INVALID_INPUT");
 const chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw new AppError("INVALID_INPUT",413)}chunks.push(value)}}
 finally{reader.releaseLock()}
 return Buffer.concat(chunks);
}
