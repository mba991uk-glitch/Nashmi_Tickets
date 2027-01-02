import PostalMime from "postal-mime";
const recipients = new Set(["support@nashmitickets.com", "booking@nashmitickets.com", "info@nashmitickets.com"]);
const enc = new TextEncoder(), dec = new TextDecoder();
const MAX_RAW = 25 * 1024 * 1024;
const idPattern = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const headers = {"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff", "Content-Security-Policy":"default-src 'none'; sandbox"};
const json = (v,status=200)=>Response.json(v,{status,headers});
async function aes(env) {
  if (!/^[0-9a-f]{64}$/.test(env.MAIL_ENCRYPTION_KEY ?? "")) throw new Error("storage_key_missing");
  return crypto.subtle.importKey("raw",Uint8Array.from(env.MAIL_ENCRYPTION_KEY.match(/../g),v=>parseInt(v,16)),{name:"AES-GCM"},false,["encrypt","decrypt"]);
}
async function encrypt(env,key,bytes) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const result=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(key)},await aes(env),bytes);
  const out=new Uint8Array(12+result.byteLength);out.set(iv);out.set(new Uint8Array(result),12);
  await env.MAILBOX.put(key,out);
}
async function decrypt(env,key) {
  const object=await env.MAILBOX.get(key);if(!object)return null;
  const bytes=new Uint8Array(await object.arrayBuffer());
  return crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:enc.encode(key)},await aes(env),bytes.subarray(12));
}
async function authorized(request,env) {
  const token=env.MAIL_API_TOKEN;
  if (!/^[0-9a-f]{64}$/.test(token??"")) return false;
  const provided=request.headers.get("Authorization");
  if (!provided || !/^Bearer [0-9a-f]{64}$/.test(provided)) return false;
  const key=await crypto.subtle.importKey("raw",enc.encode(token),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
  const signature=await crypto.subtle.sign("HMAC",key,enc.encode("Bearer "+token));
  return crypto.subtle.verify("HMAC",key,signature,enc.encode(provided));
}
async function readOriginal(env,id) {
  const data=await decrypt(env,"mail/"+id);
  if (!data)return null;
  const view=new DataView(data);const len=view.getUint32(0);
  if(len>65536||4+len>data.byteLength)throw new Error("invalid_envelope");
  return {envelope:JSON.parse(dec.decode(new Uint8Array(data,4,len))),raw:new Uint8Array(data,4+len)};
}
async function parse(raw) {return PostalMime.parse(raw);}
function attachmentList(mail) {return (mail.attachments??[]).map((a,index)=>({index,filename:a.filename??null,mimeType:a.mimeType??"application/octet-stream",size:a.content.byteLength,contentId:a.contentId??null}));}
export default {
  async email(message,env) {
    const to=message.to.toLowerCase();
    if (!recipients.has(to)){message.setReject("Recipient not supported");return;}
    if (message.rawSize>MAX_RAW){message.setReject("Message exceeds accepted size");return;}
    const receivedAt=new Date().toISOString();
    const id=Date.now()+"-"+crypto.randomUUID();
    const raw=await new Response(message.raw).arrayBuffer();
    if(raw.byteLength>MAX_RAW){message.setReject("Message exceeds accepted size");return;}
    const envelope={id,from:message.from,to,receivedAt,rawSize:raw.byteLength};
    const meta=enc.encode(JSON.stringify(envelope));
    const combined=new Uint8Array(4+meta.byteLength+raw.byteLength);
    new DataView(combined.buffer).setUint32(0,meta.byteLength);combined.set(meta,4);combined.set(new Uint8Array(raw),4+meta.byteLength);
    // Persist complete original message before attempting MIME parsing.
    await encrypt(env,"mail/"+id,combined);
    // Durable pending marker; it is acknowledged only after the site commits to Neon.
    // The full archive remains independent, including if this marker write fails.
    await encrypt(env,"index/"+id,enc.encode(JSON.stringify(envelope)));

  },
  async fetch(request,env) {
    const u=new URL(request.url);
    if(u.pathname!=="/api/inbound-email")return json({error:"NOT_FOUND"},404);
    if(!await authorized(request,env))return json({error:"UNAUTHORIZED"},401);
    if(request.method==="POST"){
      const id=u.searchParams.get("ack");if(!id||!idPattern.test(id))return json({error:"INVALID_ID"},400);
      await env.MAILBOX.delete("index/"+id);
      return json({ok:true});
    }
    if(request.method!=="GET")return json({error:"METHOD_NOT_ALLOWED"},405);
    try {
      const id=u.searchParams.get("id");
      if(!id) {
        const prefix=u.searchParams.get("pending")==="1"?"index/":"mail/";
        const page=await env.MAILBOX.list({prefix,limit:50,cursor:u.searchParams.get("cursor")||undefined});
        return json({messages:page.objects.map(o=>({id:o.key.slice(prefix.length),receivedAt:o.uploaded.toISOString()})),cursor:page.truncated?page.cursor:null});
      }
      if(!idPattern.test(id))return json({error:"INVALID_ID"},400);
      const original=await readOriginal(env,id);if(!original)return json({error:"NOT_FOUND"},404);
      if(u.searchParams.get("raw")==="1")return new Response(original.raw,{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=message.eml"}});
      let mail;
      try{mail=await parse(original.raw)}catch{
        if(u.searchParams.has("attachment"))return json({error:"NOT_FOUND"},404);
        return json({...original.envelope,subject:"(Unable to parse message)",text:"",html:"",attachments:[],parseError:true});
      }
      const attachment=u.searchParams.get("attachment");
      if(attachment!==null) {
        if(!/^\d+$/.test(attachment)||!mail.attachments?.[Number(attachment)])return json({error:"NOT_FOUND"},404);
        const item=mail.attachments[Number(attachment)];
        return new Response(item.content,{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=attachment"}});
      }
      return json({...original.envelope,headerFrom:mail.from??null,subject:mail.subject??"",text:mail.text??"",html:mail.html??"",messageId:mail.messageId??null,inReplyTo:mail.inReplyTo??null,attachments:attachmentList(mail)});
    } catch {return json({error:"INBOUND_EMAIL_UNAVAILABLE"},503);}
  }
};
