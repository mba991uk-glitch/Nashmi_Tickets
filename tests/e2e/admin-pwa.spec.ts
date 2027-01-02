import {test,expect,devices,chromium,webkit} from "@playwright/test";
const baseURL=process.env.TEST_BASE_URL||"http://localhost:3000";
const chromeOptions=process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]}:{};

// No real credentials or administrative mutations are used by these tests.
test("Admin Android: distinct install identity, private offline behavior, customer app unchanged",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["Pixel 7"],baseURL});
  const page=await context.newPage();
  await page.route("**/api/**",route=>route.fulfill({status:403,json:{error:"ACCESS_DENIED"}}));
  const response=await page.goto("/admin");
  expect(response?.headers()["cache-control"]).toContain("no-store");
  const button=page.getByRole("button",{name:"تثبيت تطبيق الإدارة"});
  await expect(button).toBeVisible();
  await expect(page.locator("input[type=password]")).toBeVisible();
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute("href","/admin.webmanifest");
  await expect(page.locator('meta[name=apple-mobile-web-app-title]')).toHaveAttribute("content","Nashmi Admin");
  const manifest=await page.request.get("/admin.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const m=await manifest.json();
  expect(m).toMatchObject({name:"Nashmi Admin",id:"/admin",start_url:"/admin",scope:"/admin",display:"standalone"});
  for(const icon of m.icons){const res=await page.request.get(icon.src);expect(res.ok()).toBeTruthy();const bytes=await res.body();expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icon.sizes);}
  await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),{timeout:15000}).toContain("/admin-sw.js");
  const session=await context.newCDPSession(page);
  expect((await session.send("Page.getInstallabilityErrors")).installabilityErrors).toEqual([]);
  await page.evaluate(()=>{
   const event=new Event("beforeinstallprompt",{cancelable:true});
   Object.assign(event,{prompt:()=>{document.documentElement.dataset.prompted="yes";return Promise.resolve();},userChoice:Promise.resolve({outcome:"dismissed"})});
   window.dispatchEvent(event);
  });
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-prompted","yes");
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole("status").filter({hasText:"Chrome"})).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("appinstalled")));
  await expect(button).toHaveCount(0);
  expect(await page.evaluate(()=>caches.keys())).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading",{name:"لا يوجد اتصال بالإنترنت"})).toBeVisible();
  await expect(page.locator("input")).toHaveCount(0);
  expect(await page.evaluate(()=>caches.keys())).toEqual([]);
  await context.setOffline(false);
  await page.goto("/");
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute("href","/manifest.webmanifest");
  await expect(page.getByRole("button",{name:"تثبيت التطبيق",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"تثبيت تطبيق الإدارة"})).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),{timeout:15000}).toContain("/sw.js");
  expect(await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(r=>new URL(r.scope).pathname).sort())).toEqual(["/","/admin"]);
  await page.goto("/admin");
  await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)).toContain("/admin-sw.js");
 }finally{await browser.close();}
});

for(const engine of ["webkit","chromium"] as const)test(`Admin iPhone (${engine}): installation guidance and standalone mode`,async()=>{
 const browser=engine==="webkit"?await webkit.launch():await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["iPhone 13"],baseURL});
  const page=await context.newPage();
  await page.route("**/api/**",route=>route.fulfill({status:403,json:{error:"ACCESS_DENIED"}}));
  await page.goto("/admin");
  const button=page.getByRole("button",{name:"تثبيت تطبيق الإدارة"});
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("status").filter({hasText:"Safari"})).toContainText("إضافة إلى الشاشة الرئيسية");
  await expect(page.locator('meta[name=apple-mobile-web-app-title]')).toHaveAttribute("content","Nashmi Admin");
  await page.addInitScript(()=>Object.defineProperty(navigator,"standalone",{value:true,configurable:true}));
  await page.reload();
  await expect(page.locator("input[type=password]")).toBeVisible();
  await expect(button).toHaveCount(0);
 }finally{await browser.close();}
});

test("Admin Android: captures install event before hydration and uses it from the login screen",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["Pixel 7"],baseURL});
  const page=await context.newPage();
  await page.addInitScript(()=>{
   const original=window.addEventListener;
   let early=false;
   window.addEventListener=function(type:string,listener:any,options?:any){
    original.call(window,type,listener,options);
    if(type==="beforeinstallprompt"&&!early){
     early=true;
     const event=new Event(type,{cancelable:true});
     Object.assign(event,{prompt:()=>{document.documentElement.dataset.earlyPrompt="yes";return Promise.resolve();},userChoice:Promise.resolve({outcome:"accepted"})});
     window.dispatchEvent(event);
    }
   } as typeof window.addEventListener;
  });
  await page.route("**/api/**",route=>route.fulfill({status:403,json:{error:"ACCESS_DENIED"}}));
  await page.goto("/admin");
  const button=page.getByRole("button",{name:"تثبيت تطبيق الإدارة"});
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-early-prompt","yes");
  await expect(button).toHaveCount(0);
 }finally{await browser.close();}
});

test("Admin Android: logged-in sidebar invokes the original browser prompt",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["Pixel 7"],baseURL});
  const page=await context.newPage();
  await page.route("**/api/**",route=>route.fulfill({status:403,json:{error:"ACCESS_DENIED"}}));
  await page.route("**/api/admin/me",route=>route.fulfill({json:{id:"test",name:"Test owner",role:"owner",environment:"sandbox",permissions:["overview","bookings","customers","payments","finance"]}}));
  await page.goto("/admin");
  await page.getByRole("button",{name:"القائمة الإدارية"}).click();
  const button=page.getByRole("button",{name:"تثبيت تطبيق الإدارة"});
  await expect(button).toBeVisible();
  await page.evaluate(()=>{
   const event=new Event("beforeinstallprompt",{cancelable:true});
   Object.assign(event,{prompt:()=>{document.documentElement.dataset.sidebarPrompt="yes";return Promise.resolve();},userChoice:Promise.resolve({outcome:"accepted"})});
   window.dispatchEvent(event);
  });
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-sidebar-prompt","yes");
  await expect(button).toHaveCount(0);
 }finally{await browser.close();}
});

test("Admin-only light/dark theme persists and mobile unread counters refresh",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["Pixel 7"],baseURL,serviceWorkers:"block"});
  const page=await context.newPage();
  let counts={serviceRequests:5,supportTickets:3};
  await page.route("**/api/**",route=>route.fulfill({status:403,json:{error:"ACCESS_DENIED"}}));
  await page.route("**/api/admin/me",route=>route.fulfill({json:{id:"test",name:"Test owner",role:"owner",environment:"sandbox",permissions:["overview","operations"]}}));
  await page.route("**/api/admin/unread-counts",route=>route.fulfill({json:counts}));
  await page.route("**/api/admin/service-boxes",route=>route.fulfill({json:{boxes:[{key:"new",label:["جديد / يحتاجك","New / needs you"],total:5,unread:5},{key:"at-nuitee",label:["عند نويتي","With Nuitee"],total:0,unread:0}],unmatched:[]}}));
  await page.route("**/api/admin/service-requests?*",route=>route.fulfill({json:{box:"new",rows:[],page:1,total:0,pageSize:25}}));
  await page.goto("/admin?tab=service-requests");
  const root=page.locator(".ad-root");await expect(root).toHaveAttribute("data-admin-theme","light");
  await expect(page.locator(".ad-menu-unread")).toHaveText("8");
  await page.getByRole("button",{name:"الوضع الليلي"}).click();
  await expect(root).toHaveAttribute("data-admin-theme","dark");
  await expect(page.locator(".ad-panel")).toHaveCSS("background-color","rgb(24, 34, 53)");
  await expect(page.locator(".ad-service-box.unread")).toHaveCSS("background-color","rgb(180, 35, 24)");
  await expect(page.locator(".ad-service-box:not(.unread)")).toHaveCSS("background-color","rgb(24, 34, 53)");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  await page.getByRole("button",{name:"القائمة الإدارية"}).click();
  await expect(page.locator(".ad-sidebar button").filter({hasText:"طلبات خدمة العملاء"}).locator(".ad-nav-unread")).toHaveText("5");
  await expect(page.locator(".ad-sidebar button").filter({hasText:"تذاكر الدعم"}).locator(".ad-nav-unread")).toHaveText("3");
  counts={serviceRequests:0,supportTickets:4};
  await expect(page.locator(".ad-sidebar button").filter({hasText:"طلبات خدمة العملاء"}).locator(".ad-nav-unread")).toHaveCount(0,{timeout:15000});
  await expect(page.locator(".ad-sidebar button").filter({hasText:"تذاكر الدعم"}).locator(".ad-nav-unread")).toHaveText("4");
  await page.reload();await expect(root).toHaveAttribute("data-admin-theme","dark");
  await page.getByRole("button",{name:"الوضع النهاري"}).click();await expect(root).toHaveAttribute("data-admin-theme","light");
  await expect(page.locator(".ad-panel")).toHaveCSS("background-color","rgb(255, 255, 255)");
  expect(await page.evaluate(()=>localStorage.getItem("nt_theme"))).toBeNull();
 }finally{await browser.close()}
});
