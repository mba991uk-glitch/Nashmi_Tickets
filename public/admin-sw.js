// Admin is deliberately online-only: never write administrative responses to Cache Storage.
const OFFLINE = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Nashmi Admin</title><style>body{font-family:system-ui;background:#f2f4f7;color:#141948;margin:0;padding:24px;min-height:90vh;display:grid;place-items:center}main{max-width:420px;text-align:center}a{display:inline-block;background:#2f3bab;color:#fff;padding:12px 24px;border-radius:12px;text-decoration:none}</style><main><h1>لا يوجد اتصال بالإنترنت</h1><p>تتطلب لوحة الإدارة اتصالًا آمنًا بالإنترنت.</p><a href="/admin">إعادة المحاولة</a><p lang="en" dir="ltr">Nashmi Admin requires an internet connection.</p></main></html>';
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET")return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin)return;
 if(request.mode==="navigate"&&(url.pathname==="/admin"||url.pathname.startsWith("/admin/"))){
  event.respondWith(fetch(request,{cache:"no-store"}).catch(()=>new Response(OFFLINE,{status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})));
 }else if(url.pathname.startsWith("/api/admin/")){
  event.respondWith(fetch(request,{cache:"no-store"}));
 }
});
