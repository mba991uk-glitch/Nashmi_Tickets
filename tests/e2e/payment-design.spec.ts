import {test,expect} from "@playwright/test";
for(const lang of ["ar","en"])for(const theme of ["light","dark"])test(`payment ${lang} ${theme}: final settlement amount and official form in both states`,async({page})=>{
 const price={amount:653.69,currency:"USD"},summary={kind:"flights",title:"ND",subtitle:"AMM → IST",date:"2027-01-14",price,passportRequired:false,refundable:false,stops:0,minutes:120,segments:[{segmentKey:"out",origin:"AMM",destination:"IST",carrier:"ND",flight:"ND1",departure:"2027-01-14T10:00:00Z",arrival:"2027-01-14T12:00:00Z",minutes:120,direction:"OUTBOUND"}]};
 const booking={id:"test-payment",kind:"flights",status:"PAYMENT_PENDING",paymentStatus:"READY",ticketStatus:"NOT_ISSUED",reference:null,summary,price,refund:null,paymentRevision:"a".repeat(64)};
 const extras={booking:{...booking,status:"EXTRAS_PENDING",paymentStatus:"NONE"},extras:{options:[],selected:[],version:0,passengerTypes:[0]},paymentReady:false};
 let paymentCalls=0;
 await page.addInitScript(({lang,theme})=>{localStorage.setItem("nt_lang",lang);localStorage.setItem("nt_theme",theme);localStorage.setItem("nt_currency","JOD")},{lang,theme});
 await page.route("**/api/**",route=>{const p=new URL(route.request().url()).pathname.split("/").pop();
  if(p==="payment"){paymentCalls++;expect(route.request().postDataJSON()).toEqual({bookingId:booking.id,revision:booking.paymentRevision});return route.fulfill({json:{publicKey:"sandbox",secretKey:"test-only"}})}
  return route.fulfill(p==="search"?{json:{offers:[{token:"payment-test",summary}]}}:p==="verify"?{json:{summary,offerToken:"payment-test"}}:p==="checkout"?{json:extras}:p==="flight-extras-confirm"?{json:{booking,paymentReady:true}}:p==="rates"?{json:{rates:{USD:1,JOD:.709}}}:{status:503,json:{error:"UNAVAILABLE"}})
 });
 await page.route("https://payment-wrapper.liteapi.travel/**",route=>route.fulfill({contentType:"application/javascript",body:'window.LiteAPIPayment=class{constructor(c){this.c=c} handlePayment(){let target=document.querySelector(this.c.targetElement);let frame=document.createElement("div");frame.className="test-provider-widget";frame.style.cssText="padding:12px;background:white;color:#17213a;";frame.textContent="Secure payment provider";let b=document.createElement("button");b.className="lp-submit-button";b.textContent=this.c.submitButton.text;frame.append(b);target.append(frame)}}'}));
 await page.goto("/");
 await page.getByRole("button",{name:lang==="ar"?"ابحث عن الرحلات":"Search flights",exact:true}).click();
 await page.locator(".jet-flight-ticket").first().getByRole("button",{name:lang==="ar"?"عرض تفاصيل الرحلة":"View flight details"}).click();
 await page.getByRole("button",{name:lang==="ar"?"المتابعة إلى بيانات المسافرين":"Continue to traveller details"}).click();
 const form=page.locator(".checkout-fields");
 for(const [name,value] of Object.entries({email:"sample@example.com",firstName:"Elena",lastName:"Martinez",phone:"790123456",p0firstName:"Elena",p0lastName:"Martinez",p0birthday:"1990-06-15"}))await form.locator('[name="'+name+'"]').fill(value);
 await form.locator('[name="p0nationality"]').selectOption("JO");await form.locator('input[type="checkbox"]').check();
 await page.getByRole("button",{name:lang==="ar"?"المتابعة إلى الخدمات الإضافية":"Continue to extras"}).click();
 await page.getByRole("button",{name:lang==="ar"?"المتابعة إلى الدفع":"Continue to payment"}).click();
 const modal=page.locator(".checkout-payment");await expect(modal).toBeVisible();
 await expect(modal.locator(".checkout-steps .done svg")).toHaveCount(3);
 await expect(modal.locator(".payment-charge strong")).toHaveText(/(?:653\.69\s*USD|USD\s*653\.69)/);
 await expect(modal.locator(".payment-notes p")).toHaveCount(2);
 await expect(modal.locator(".checkout-security-note")).toContainText(lang==="ar"?"نستخدم تقنيات تشفير حديثة":"We use modern encryption");
 await expect(modal.locator(".cancel-status-note")).toHaveCount(0);
 await expect(modal.locator(".payment-launch")).toHaveCSS("background-color","rgb(255, 196, 0)");
 expect(paymentCalls).toBe(0);
 async function fit(){for(const width of [320,390,430,760,1440]){await page.setViewportSize({width,height:900});const result=await modal.evaluate(e=>({overflow:e.scrollWidth>e.clientWidth+1,fit:[...e.querySelectorAll(".payment-charge,.payment-receipt,.payment-launch,.payment-target,.payment-notes")].every(x=>{const r=x.getBoundingClientRect(),m=e.getBoundingClientRect();return r.width===0||r.left>=m.left-1&&r.right<=m.right+1}),photo:getComputedStyle(e.querySelector(".modal-header")!,"::before").backgroundImage}));expect(result.overflow||!result.fit,JSON.stringify({width,lang,theme,result})).toBe(false);expect(result.photo).toContain("/sky-nashmi.webp")}}
 await fit();
 await page.setViewportSize({width:390,height:900});await modal.evaluate(e=>e.scrollTop=0);await page.screenshot({path:`/tmp/nt-payment-before-${lang}-${theme}.png`});
 await modal.locator(".payment-launch").click();
 await expect(modal.locator(".test-provider-widget")).toBeVisible();
 await expect(modal.locator(".payment-launch")).toHaveCount(0);
 await expect(modal.locator(".payment-charge strong")).toHaveText(/(?:653\.69\s*USD|USD\s*653\.69)/);
 await expect(modal.locator(".lp-submit-button")).toHaveCSS("background-color","rgb(255, 196, 0)");
 await expect(modal.locator(".back-details:visible")).toHaveCount(0);
 expect(paymentCalls).toBe(1);
 await fit();
 await page.setViewportSize({width:390,height:900});await modal.evaluate(e=>e.scrollTop=0);await page.screenshot({path:`/tmp/nt-payment-after-${lang}-${theme}.png`});
});
