import worker from "./nashmi-email-inbound.mjs";
import assert from "node:assert/strict";
const contents=new Map();
const env={MAIL_ENCRYPTION_KEY:"a".repeat(64),MAIL_API_TOKEN:"b".repeat(64),MAILBOX:{
 async put(k,v){contents.set(k,v.slice())},
 async delete(k){contents.delete(k)},
 async get(k){const v=contents.get(k);return v?{arrayBuffer:async()=>v.buffer}:null},
 async list({prefix}){return {objects:[...contents.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,uploaded:new Date()})),truncated:false}}
}};
const mime=["From: Alice <alice@example.test>","To: support@nashmitickets.com","Subject: Test message","Message-ID: <test@example.test>","MIME-Version: 1.0","Content-Type: multipart/mixed; boundary=part","","--part","Content-Type: text/plain; charset=utf-8","","Hello support","--part","Content-Type: text/plain; name=test.txt","Content-Disposition: attachment; filename=test.txt","Content-Transfer-Encoding: base64","","YWJj","--part--",""].join("\r\n");
const raw=new TextEncoder().encode(mime);
for(const recipient of ["support","booking","info"])await worker.email({to:recipient+"@nashmitickets.com",from:"alice@example.test",rawSize:raw.length,raw:new Blob([raw]).stream(),setReject(){throw Error("unexpected reject")}},env);
assert.equal(contents.size,6);
assert.ok(![...contents.values()].some(v=>new TextDecoder().decode(v).includes("Hello support")));
const base="https://nashmitickets.com/api/inbound-email";
const auth={headers:{Authorization:"Bearer "+env.MAIL_API_TOKEN}};
assert.equal((await worker.fetch(new Request(base),env)).status,401);
const ls=await (await worker.fetch(new Request(base,auth),env)).json();assert.equal(ls.messages.length,3);
const id=ls.messages[0].id;
const msg=await (await worker.fetch(new Request(base+"?id="+id,auth),env)).json();
assert.equal(msg.subject,"Test message");assert.ok(msg.text.includes("Hello support"));assert.equal(msg.attachments.length,1);assert.equal(msg.attachments[0].filename,"test.txt");
assert.equal(await (await worker.fetch(new Request(base+"?id="+id+"&attachment=0",auth),env)).text(),"abc");
assert.equal(await (await worker.fetch(new Request(base+"?id="+id+"&raw=1",auth),env)).text(),mime);
const pending=await (await worker.fetch(new Request(base+"?pending=1",auth),env)).json();assert.equal(pending.messages.length,3);
assert.equal((await worker.fetch(new Request(base+"?ack="+id,{...auth,method:"POST"}),env)).status,200);
assert.equal((await (await worker.fetch(new Request(base+"?pending=1",auth),env)).json()).messages.length,2);
assert.equal((await (await worker.fetch(new Request(base,auth),env)).json()).messages.length,3);
assert.equal((await worker.fetch(new Request(base+"?ack="+id,{method:"POST"}),env)).status,401);
let rejected=false;await worker.email({to:"unknown@nashmitickets.com",setReject(){rejected=true}},env);assert.ok(rejected);
console.log("PASS: 3 routes, encrypted storage, authorization, subject/text, MIME attachment, raw message, unknown-receiver rejection");
