import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
for(const english of [false,true])test((english?"English":"Arabic")+" shows provider updates and guest-only check-in on mobile",async({page})=>{
 const price={amount:100,currency:"USD"};
 const base={status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",reference:"TEST",price};
 const notice=(kind:string)=>({key:kind,kind,at:"2026-12-30T12:00:00Z",review:false,email:true});
 const flight={...base,id:"flight",kind:"flights",summary:{kind:"flights",title:"Airline",subtitle:"AMM → FRA",date:"2027-02-01",price,segments:[{origin:"AMM",destination:"FRA",direction:"OUTBOUND",departure:"2027-02-01T09:00:00+03:00",arrival:"2027-02-01T12:00:00+01:00",flight:"RJ123",carrier:"Airline",minutes:300}],providerUpdates:{notices:[notice("schedule_changed")]}}};
 const hotel={...base,id:"hotel",kind:"hotels",summary:{kind:"hotels",title:"Hotel",subtitle:"Room",date:"2027-02-01",endDate:"2027-02-03",price,providerUpdates:{notices:[notice("hotel_checkin")],checkinAvailable:true,checkinUpdatedAt:"2026-12-30T12:00:00Z"}}};
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/bookings")return route.fulfill({json:{bookings:[flight,hotel]}});
  if(path==="/api/booking-checkin")return route.fulfill({json:{instructions:"Door code 1234",idRequired:true,arrivalTimeRequested:false,hasCommunication:false,additionalPhones:[]}});
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/my-bookings");
 if(english)await page.getByRole("button",{name:"English",exact:true}).click();
 await expect(page.getByText(english?"Flight schedule change":"تغيير في جدول الرحلة",{exact:true})).toBeVisible();
 await expect(page.getByText("2027-02-01 09:00",{exact:true})).toBeVisible();
 await expect(page.getByText("Door code 1234")).toHaveCount(0);
 await page.getByRole("button",{name:english?"View check-in instructions":"عرض تعليمات تسجيل الوصول"}).click();
 await expect(page.getByText("Door code 1234")).toBeVisible();
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  expect(await page.locator(".booking-status-page").evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
 }
});
