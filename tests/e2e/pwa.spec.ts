import {test,expect,devices,chromium,webkit} from "@playwright/test";
const base=process.env.TEST_BASE_URL||"http://localhost:3000";
const chromeOptions=process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]}:{};

// Browser-engine/device emulation; the operating system's native install sheet is not automated.
test("Android: manifest and service worker, native install route, dismissal fallback and installed state",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["Pixel 7"],baseURL:base});
  const page=await context.newPage();
  await page.route("**/api/**",r=>r.abort());
  await page.goto("/");
  const button=page.getByRole("button",{name:"تثبيت التطبيق"});
  await expect(button).toBeVisible();
  const manifest=await page.request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const m=await manifest.json();
  expect(m.display).toBe("standalone");
  expect(m.start_url).toBe("/");
  for(const icon of m.icons){const res=await page.request.get(icon.src);expect(res.ok()).toBeTruthy();const bytes=await res.body();expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icon.sizes);}
  await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL??null),{timeout:15000}).toContain("/sw.js");
  const session=await context.newCDPSession(page);
  const result=await session.send("Page.getInstallabilityErrors");
  expect(result.installabilityErrors).toEqual([]);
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
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading",{name:"لا يوجد اتصال بالإنترنت"})).toBeVisible();
 }finally{await browser.close();}
});

for(const engine of ["webkit","chromium"] as const)test(`iPhone (${engine}): installation instructions and no button in standalone mode`,async()=>{
 const browser=engine==="webkit"?await webkit.launch():await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({...devices["iPhone 13"],baseURL:base});
  const page=await context.newPage();
  await page.route("**/api/**",r=>r.abort());
  await page.goto("/");
  const button=page.getByRole("button",{name:"تثبيت التطبيق"});
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("status").filter({hasText:"Safari"})).toContainText("إضافة إلى الشاشة الرئيسية");
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content","yes");
  await page.addInitScript(()=>Object.defineProperty(navigator,"standalone",{value:true,configurable:true}));
  await page.reload();
  await expect(page.getByRole("heading",{level:1})).toBeVisible();
  // Wait for client hydration before proving the installed-mode action stays hidden.
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  await expect(button).toHaveCount(0);
 }finally{await browser.close();}
});

test("Desktop design: no new install control",async()=>{
 const browser=await chromium.launch(chromeOptions);
 try{
  const context=await browser.newContext({baseURL:base,viewport:{width:1440,height:900}});
  const page=await context.newPage();
  await page.route("**/api/**",r=>r.abort());
  await page.goto("/");
  await expect(page.getByRole("heading",{level:1})).toBeVisible();
  await expect(page.getByRole("button",{name:"تثبيت التطبيق"})).toHaveCount(0);
 }finally{await browser.close();}
});
