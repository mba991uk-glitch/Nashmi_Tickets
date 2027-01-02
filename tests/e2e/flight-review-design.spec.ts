import {test,expect,type Page} from "@playwright/test";
import type {Offer,Segment} from "../../src/server/providers/nuitee/types";
const outbound:Segment={origin:"AMM",destination:"IST",departure:"2027-01-13T07:50:00",arrival:"2027-01-13T10:08:00",carrier:"ND",flight:"ND4806",direction:"OUTBOUND",minutes:138};
const inbound:Segment={origin:"IST",destination:"AMM",departure:"2027-01-20T19:20:00",arrival:"2027-01-20T21:38:00",carrier:"ND",flight:"ND5978",direction:"INBOUND",minutes:138};
const cheap:Offer={token:"review-cheap",summary:{kind:"flights",title:"ND",subtitle:"AMM → IST",date:"2027-01-13",endDate:"2027-01-20",price:{amount:194.925,currency:"JOD"},refundable:false,changeable:false,fareMessages:["Non-refundable ticket","Non-changeable ticket","Non-refundable ticket"],stops:0,minutes:276,segments:[outbound,inbound],baggage:[{type:"personal",pieces:1,weight:5,passengerType:"ALL"}]}};
const alt:Offer={token:"review-alternative",summary:{...cheap.summary,price:{amount:237.714,currency:"JOD"},refundable:null,changeable:null,fareMessages:["The change fee varies by itinerary.","A fare difference may apply.","Check airline conditions before departure."],baggage:[{type:"cabin",pieces:1,weight:8},{type:"checked",pieces:1,weight:23}]}};
const connection:Offer={token:"review-connection",summary:{...cheap.summary,title:"Connection",refundable:null,changeable:null,fareMessages:undefined,price:{amount:225,currency:"JOD"},stops:1,segments:[{...outbound,destination:"DOH",arrival:"2027-01-13T09:10:00",minutes:80},{...outbound,origin:"DOH",departure:"2027-01-13T12:10:00",arrival:"2027-01-13T15:10:00",flight:"ND4807",minutes:180}, {...inbound,arrival:"2027-01-21T00:10:00",minutes:290}]}};
async function mock(page:Page){
 const verified:string[]=[];let current:Offer[]=[];
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/search"){const q=route.request().postDataJSON();current=[cheap,alt,connection].map(o=>({...o,summary:{...o.summary,segments:q.returnDate?o.summary.segments:o.summary.segments?.filter(s=>s.direction==="OUTBOUND")}}));return route.fulfill({json:{offers:current}})}
  if(path==="/api/verify"){const token=route.request().postDataJSON().offerToken;verified.push(token);const o=current.find(x=>x.token===token)!;return route.fulfill({json:{summary:o.summary,offerToken:token}})}
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 return verified;
}
for(const lang of ["ar","en"])test(`Flight review ${lang}: exact data, five mobile widths, both themes, actual progress`,async({page})=>{
 const verified=await mock(page);await page.addInitScript(l=>localStorage.setItem("nt_lang",l),lang);await page.goto("/");
 await expect(page.locator("html")).toHaveAttribute("dir",lang==="ar"?"rtl":"ltr");
 await page.getByRole("button",{name:lang==="ar"?"ابحث عن الرحلات":"Search flights",exact:true}).click();
 await page.locator(".jet-flight-ticket").first().getByRole("button",{name:lang==="ar"?"عرض تفاصيل الرحلة":"View flight details"}).click();
 const modal=page.locator(".flight-review");
 await expect(modal.locator(".review-ticket")).toHaveCount(2);
 await expect(modal.locator(".review-point b")).toHaveText(["AMM","IST","IST","AMM"]);
 await expect(modal.locator(".review-point strong")).toHaveText(["07:50","10:08","19:20","21:38"]);
 await expect(modal.locator(".review-flight")).toContainText(["ND4806","ND5978"]);
 await expect(modal.locator(".checkout-steps .active")).toHaveAttribute("aria-current","step");
 await expect(modal.locator(".checkout-steps .done")).toHaveCount(0);
 await expect(modal.locator(".fare-option")).toHaveCount(1);
 const conditions=modal.locator(".fare-terms-card");
 await expect(conditions).toHaveCount(1);
 await expect(conditions.locator(".fare-terms-row")).toHaveCount(2);
 await expect(conditions).toContainText(lang==="ar"?"التذكرة غير قابلة للاسترداد":"Non-refundable ticket");
 await expect(conditions.locator(".fare-terms-notes")).toHaveCount(0);
 await expect(modal.locator(".flight-details > ul")).toHaveCount(0);
 expect(verified).toEqual(["review-cheap"]);
 for(const theme of ["light","dark"]){
  if(theme==="dark"){
   await modal.getByRole("button",{name:lang==="ar"?"إغلاق":"Close",exact:true}).click();
   await page.locator(".theme-toggle").click();
   await page.locator(".jet-flight-ticket").first().getByRole("button",{name:lang==="ar"?"عرض تفاصيل الرحلة":"View flight details"}).click();
   await expect(modal.locator(".review-ticket")).toHaveCount(2);
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
  for(const width of [320,360,390,430,760,1440]){
   await page.setViewportSize({width,height:900});
   const result=await modal.evaluate(e=>{
    const rect=(el:Element)=>el.getBoundingClientRect();
    const within=(el:Element)=>el.scrollWidth<=el.clientWidth+1&&rect(el).left>=rect(e).left-1&&rect(el).right<=rect(e).right+1;
    const rows=[...e.querySelectorAll(".review-route")].map(r=>[...r.children].map(rect).sort((a,b)=>a.left-b.left));
    const cards=[...e.querySelectorAll(".review-ticket")].map(rect);
    return {overflow:e.scrollWidth>e.clientWidth+1,fit:[...e.querySelectorAll(".review-point,.review-flight,.review-ticket-meta,.fare-option,.fare-terms-card,.fare-terms-row,.checkout-summary,.modal-header")].every(within),
    rows:rows.every(r=>r[0].right<=r[1].left+1&&r[1].right<=r[2].left+1),
    cardWidth:cards.every(c=>Math.abs(c.width-cards[0].width)<1),photo:getComputedStyle(e.querySelector(".modal-header")!,"::before").backgroundImage,step:getComputedStyle(e.querySelector(".checkout-steps .active span")!).backgroundColor};
   });
   expect(result.overflow||!result.fit||!result.rows||!result.cardWidth,JSON.stringify({lang,theme,width,result})).toBe(false);expect(result.photo).toContain("/cards/flights.webp");expect(result.step).toBe("rgb(254, 191, 2)");
  }
 }
 await modal.locator(".fare-option").click();
 await expect.poll(()=>verified.at(-1)).toBe("review-alternative");
 await expect(conditions.locator(".fare-terms-row dd")).toHaveText(Array(2).fill(lang==="ar"?"غير موضح من المزود":"Not specified by the provider"));
 await expect(conditions.locator(".fare-terms-notes")).toBeHidden();
 await conditions.locator("summary").click();
 await expect(conditions.locator(".fare-terms-notes li")).toHaveText(alt.summary.fareMessages!);
 await page.setViewportSize({width:320,height:900});
 expect(await conditions.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await expect(modal.locator(".allowances")).toContainText("23");await expect(modal.locator(".checkout-summary strong")).not.toHaveText("");
 await expect(modal.locator(".checkout-summary strong")).toHaveText(new Intl.NumberFormat(lang==="ar"?"ar-JO":"en",{style:"currency",currency:"JOD"}).format(237.714));
 await modal.getByRole("button",{name:lang==="ar"?"المتابعة إلى بيانات المسافرين":"Continue to traveller details"}).click();
 await expect(page.locator(".checkout-fields")).toBeVisible();await expect(page.locator(".checkout-steps .done")).toHaveCount(1);await expect(page.locator(".flight-review")).toHaveCount(0);
});
test("Connection and overnight arrival remain visible; one-way review has no return",async({page})=>{
 await mock(page);await page.goto("/");await page.getByRole("button",{name:"ابحث عن الرحلات"}).click();
 await page.locator(".jet-flight-ticket").filter({hasText:"Connection"}).getByRole("button",{name:"عرض تفاصيل الرحلة"}).click();
 const modal=page.locator(".flight-review");await expect(modal.locator(".review-ticket")).toHaveCount(2);await expect(modal.locator(".review-segment")).toHaveCount(3);await expect(modal.locator(".fare-terms-extra")).toHaveCount(0);
 await expect(modal.locator(".layover-card")).toContainText("DOH");await expect(modal.locator(".layover-card")).toContainText("3 ساعات");
 await expect(modal.locator(".review-point").last()).toContainText("21 يناير 2027");
 await modal.getByRole("button",{name:"إغلاق",exact:true}).click();await expect(modal).toHaveCount(0);
 await page.locator(".jet-results-hero").getByRole("button",{name:"تعديل البحث"}).click();await page.getByRole("button",{name:"ذهاب فقط",exact:true}).click();
 await page.getByRole("button",{name:"ابحث عن الرحلات"}).click();await page.locator(".jet-flight-ticket").first().getByRole("button",{name:"عرض تفاصيل الرحلة"}).click();await expect(modal.locator(".review-ticket")).toHaveCount(1);
});
