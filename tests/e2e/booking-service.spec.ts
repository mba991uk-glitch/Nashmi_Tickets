import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
for(const lang of ["ar","en"])test("booking service centre "+lang,async({page})=>{
 const price={amount:100,currency:"USD"};
 const base={status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",reference:"SAMPLE",price};
 const booking={...base,id:"flight",kind:"flights",summary:{kind:"flights",title:"Airline",subtitle:"AMM → FRA",date:"2099-01-03",price,segments:[{origin:"AMM",destination:"FRA",direction:"OUTBOUND",departure:"2099-01-03T09:00:00",arrival:"2099-01-03T12:00:00",flight:"RJ123",carrier:"Airline",minutes:180}]}};
 const cancelled={...booking,id:"cancelled",status:"CANCELLED",paymentStatus:"REFUND_ISSUED"};
 const requests:any[]=[];
 await page.addInitScript(l=>localStorage.setItem("nt_lang",l),lang);
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/bookings")return route.fulfill({json:{bookings:[booking,cancelled]}});
  if(path==="/api/booking-service"){
   if(route.request().method()==="POST"){const body=route.request().postDataJSON();const record={...body,status:"NEW",version:1,history:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};requests.push(record);return route.fulfill({json:record})}
   return route.fulfill({json:{requests,travellers:[{firstName:"Amir",lastName:"Example"}],categories:["help","flight_change","baggage"]}})
  }
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/my-bookings");
 await page.getByRole("button",{name:lang==="ar"?/القادمة/:/Upcoming/}).click();
 await expect(page.locator(".booking-status-card")).toHaveCount(1);
 await page.getByRole("button",{name:lang==="ar"?"إدارة الحجز وخدمة العملاء":"Manage booking & support"}).click();
 await expect(page.getByText("Amir Example")).toBeVisible();
 await page.getByLabel(lang==="ar"?"نوع الطلب":"Request type").selectOption("flight_change");
 await page.getByLabel(lang==="ar"?"تفاصيل الطلب":"Request details").fill("Please review my flight options.");
 await page.getByRole("button",{name:lang==="ar"?"إرسال الطلب":"Submit request"}).click();
 await expect(page.locator(".nt-service-request")).toContainText("Please review my flight options.");
 expect(requests[0]).toMatchObject({bookingId:"flight",category:"flight_change"});
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  expect(await page.locator(".booking-status-page").evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
 }
 await page.getByRole("button",{name:lang==="ar"?/الملغاة/:/Cancelled/}).click();
 await expect(page.locator(".booking-status-card")).toHaveCount(1);
});
