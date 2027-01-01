import {test,expect,type Page} from "@playwright/test";
import type {Offer,Segment} from "../../src/server/providers/nuitee/types";
const outbound:Segment={origin:"AMM",destination:"IST",departure:"2027-01-13T07:50:00+03:00",arrival:"2027-01-13T10:08:00+03:00",carrier:"ND",flight:"101",direction:"OUTBOUND",minutes:138};
const inbound:Segment={origin:"IST",destination:"AMM",departure:"2027-01-20T19:20:00+03:00",arrival:"2027-01-20T21:38:00+03:00",carrier:"ND",flight:"102",direction:"INBOUND",minutes:138};
const offers:Offer[]=[
 {token:"test-cheap-token",summary:{kind:"flights",title:"ND",subtitle:"AMM → IST",date:"2027-01-13",endDate:"2027-01-20",price:{amount:194.925,currency:"JOD"},refundable:false,stops:0,minutes:276,segments:[outbound,inbound],baggage:[{type:"personal",pieces:1,weight:5}]}},
 {token:"test-fast-token",summary:{kind:"flights",title:"Fast carrier",subtitle:"AMM → IST",date:"2027-01-13",endDate:"2027-01-20",price:{amount:223,currency:"JOD"},refundable:true,stops:0,minutes:200,segments:[{...outbound,minutes:100,operatingCarrier:"Fast operator"},{...inbound,minutes:100,operatingCarrier:"Fast operator"}],baggage:[]}},
 {token:"test-connect-token",summary:{kind:"flights",title:"Connection carrier",subtitle:"AMM → IST",date:"2027-01-13",endDate:"2027-01-20",price:{amount:244,currency:"JOD"},refundable:true,stops:1,minutes:380,segments:[{...outbound,destination:"DOH",arrival:"2027-01-13T09:00:00+03:00"},{...outbound,origin:"DOH",departure:"2027-01-13T11:00:00+03:00",arrival:"2027-01-13T14:00:00+03:00"},inbound]}}
];
async function mock(page:Page){
 const queries:any[]=[],verified:any[]=[];
 await page.route("**/api/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/search"){const q=route.request().postDataJSON();queries.push(q);
   const payload=q.kind==="hotels"?[{token:"hotel-test",summary:{kind:"hotels",title:"Test Hotel",subtitle:"Standard room",hotelId:"123",date:q.date,endDate:q.checkout,price:{amount:90,currency:"JOD"},refundable:true,stars:4}}]:offers.map(o=>({...o,summary:{...o.summary,segments:q.returnDate?o.summary.segments:o.summary.segments?.filter(s=>s.direction==="OUTBOUND")}}));
   return route.fulfill({json:{offers:payload}});
  }
  if(path==="/api/verify"){const body=route.request().postDataJSON();verified.push(body);const selected=offers.find(o=>o.token===body.offerToken);return route.fulfill({json:{summary:selected?.summary??offers[0].summary,offerToken:body.offerToken}})}
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 return {queries,verified};
}
for(const lang of ["ar","en"])test(`Flight results: ${lang}, both modes and five widths preserve route, price and controls`,async({page})=>{
 await mock(page);await page.addInitScript(l=>localStorage.setItem("nt_lang",l),lang);await page.goto("/");
 await expect(page.locator("html")).toHaveAttribute("dir",lang==="ar"?"rtl":"ltr");
 await page.getByRole("button",{name:lang==="ar"?"ابحث عن الرحلات":"Search flights",exact:true}).click();
 await expect(page.locator(".jet-flight-ticket")).toHaveCount(3);
 const card=page.locator(".jet-flight-ticket").first();
 await expect(card).toContainText("07:50");await expect(card).toContainText("21:38");
 await expect(card.locator(".jet-leg-label")).toHaveText(lang==="ar"?["الذهاب","العودة"]:["Outbound","Return"]);
 await expect(card.locator(".jet-airport b")).toHaveText(["AMM","IST","IST","AMM"]);
 await expect(page.locator(".jet-trip-route .jet-airport b")).toHaveText(["AMM","IST"]);
 await expect(page.locator(".jet-results-hero")).toBeVisible();
 for(const theme of ["light","dark"]){
  if(theme==="dark")await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
  for(const width of [320,360,390,430,760,1440]){
   await page.setViewportSize({width,height:900});
   const result=await page.evaluate(()=>{
    const rect=(el:Element)=>el.getBoundingClientRect();
    const fits=(el:Element)=>el.scrollWidth<=el.clientWidth+1&&rect(el).left>=-1&&rect(el).right<=innerWidth+1;
    const chips=[...document.querySelectorAll(".jet-results-inner>.jet-chips button")].map(rect);
    const lines=[...document.querySelectorAll(".jet-flight-ticket .jet-leg")].map(l=>{
     const x=[...l.children].map(rect).sort((a,b)=>a.left-b.left);return x.every((r,i)=>i===0||x[i-1].right<=r.left+1);
    });
    const hero=document.querySelector(".jet-results-hero")!;
    const icon=document.querySelector(".jet-trip-route .jet-route-line svg")!;
    const foot=document.querySelector(".jet-flight-ticket .jet-ticket-foot")!;
    const dims=[...foot.children].map(rect).sort((a,b)=>a.left-b.left);
    return {overflow:document.documentElement.scrollWidth>innerWidth,fit:[...document.querySelectorAll(".jet-flight-ticket .jet-ticket-body, .jet-flight-ticket .jet-ticket-foot>div, .jet-flight-ticket .jet-ticket-foot>button, .jet-results-hero .jet-tools button, .jet-trip-summary, .jet-results-inner>.jet-chips")].every(fits),
     bad:[...document.querySelectorAll(".jet-flight-ticket .jet-ticket-body, .jet-flight-ticket .jet-ticket-foot>div, .jet-flight-ticket .jet-ticket-foot>button, .jet-results-hero .jet-tools button, .jet-trip-summary, .jet-results-inner>.jet-chips")].filter(e=>!fits(e)).map(e=>[e.className,e.scrollWidth,e.clientWidth,rect(e).left,rect(e).right]),chips:chips.every(c=>Math.abs(c.width-chips[0].width)<1&&Math.abs(c.height-chips[0].height)<1),lines:lines.every(Boolean),foot:dims[0].right<=dims[1].left+1,
     photo:getComputedStyle(hero,"::before").backgroundImage,gold:getComputedStyle(icon).color,perforation:getComputedStyle(foot,"::before").content};
   });
   expect(result.overflow||!result.fit||!result.chips||!result.lines||!result.foot,JSON.stringify({lang,theme,width,result})).toBe(false);
   expect(result.photo).toContain("/cards/flights.webp");expect(result.gold).toBe("rgb(254, 191, 2)");expect(result.perforation).not.toBe("none");
  }
 }
});
test("sorting, filters, exact selection, one-way and hotel results remain functional",async({page})=>{
 const {queries,verified}=await mock(page);await page.goto("/");
 await page.getByRole("button",{name:"ابحث عن الرحلات",exact:true}).click();
 const list=page.locator(".jet-flight-ticket"),chips=page.locator(".jet-results-inner>.jet-chips");
 await expect(list.first().locator("h3")).toHaveText("ND");
 await chips.getByRole("button",{name:"الأسرع",exact:true}).click();await expect(list.first().locator("h3")).toHaveText("Fast carrier");
 await chips.getByRole("button",{name:"مباشرة فقط",exact:true}).click();await expect(list).toHaveCount(2);
 await chips.getByRole("button",{name:"قابلة للاسترداد",exact:true}).click();await expect(list).toHaveCount(1);await expect(page.locator(".jet-result-count")).toHaveText("1 من 3 عرض");
 await page.locator(".jet-results-hero").getByRole("button",{name:"تصفية",exact:true}).click();await expect(page.locator(".jet-filter")).toBeVisible();
 await page.locator(".jet-filter").getByRole("button",{name:"إعادة ضبط"}).click();await page.locator(".jet-filter").getByRole("button",{name:"عرض النتائج (3)"}).click();await expect(list).toHaveCount(3);
 await list.first().getByRole("button",{name:"عرض تفاصيل الرحلة"}).click();await expect.poll(()=>verified.length).toBe(1);expect(verified[0].offerToken).toBe("test-cheap-token");
 await page.reload();await page.getByRole("button",{name:"ذهاب فقط",exact:true}).click();await page.getByRole("button",{name:"ابحث عن الرحلات",exact:true}).click();await expect(list.first().locator(".jet-leg-block")).toHaveCount(1);
 expect(queries.at(-1).returnDate).toBeUndefined();
 await page.locator(".jet-results-hero").getByRole("button",{name:"تعديل البحث",exact:true}).click();
 await expect(page.getByRole("button",{name:"ذهاب فقط",exact:true})).toHaveClass("current");await page.locator(".service-tabs").getByRole("button",{name:"الفنادق",exact:true}).click();
 await page.getByRole("button",{name:"ابحث عن الفنادق",exact:true}).click();await expect(page.locator(".jet-stay")).toHaveCount(1);await expect(page.locator(".jet-flight-heading")).toHaveCount(0);
});

test("Phase 05 airline and duration filters use returned offer data",async({page})=>{
 await mock(page);await page.goto("/");await page.getByRole("button",{name:"ابحث عن الرحلات",exact:true}).click();
 await page.locator(".jet-results-hero").getByRole("button",{name:"تصفية",exact:true}).click();
 const dialog=page.locator(".jet-filter");
 await dialog.getByLabel("شركة الطيران").selectOption("Fast operator");
 await dialog.getByRole("button",{name:"عرض النتائج (1)"}).click();
 await expect(page.locator(".jet-flight-ticket")).toHaveCount(1);
 await expect(page.locator(".jet-flight-ticket")).toContainText("Fast operator");
 await page.locator(".jet-results-hero").getByRole("button",{name:"تصفية",exact:true}).click();
 await dialog.getByRole("button",{name:"إعادة ضبط"}).click();
 await dialog.getByLabel("أقصى مدة إجمالية").selectOption("360");
 await dialog.getByRole("button",{name:"عرض النتائج (2)"}).click();
 await expect(page.locator(".jet-flight-ticket")).toHaveCount(2);
});
