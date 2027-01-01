import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
for(const english of [false,true])test((english?"English":"Arabic")+" finance reports separate provider entitlements from confirmed issuance",async({page})=>{
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/admin/me")return route.fulfill({json:{id:"test",name:"Test",role:"finance",permissions:["finance","bookings","overview"],environment:"sandbox"}});
  if(path==="/api/admin/bookings")return route.fulfill({json:{rows:[],total:0,page:1,pageSize:40}});
  if(path==="/api/admin/finance-dashboard")return route.fulfill({json:{totals:[{currency:"USD",bookings:5,sold_count:4,gross_sales:"400",captured:"398",captured_count:4,due:"10",paid:null,net_count:0}],services:[{currency:"USD",kind:"flights",gross_sales:"400"}],periods:[{currency:"USD",bucket:"2026-12-31",gross_sales:"400"}],refunds:[{currency:"USD",count:5,amount:"150",issued:"80",pending:"40",review:"30",unknown:1,reviewCount:3}]}});
  return route.fulfill({status:403,json:{error:"ACCESS_DENIED"}});
 });
 await page.goto("/admin?tab=finance");
 if(english)await page.getByRole("button",{name:"English",exact:true}).click();
 await expect(page.getByText(english?"Provider-confirmed issuance":"الاسترداد المؤكد من المزود",{exact:true})).toBeVisible();
 for(const [label,ar,value] of [["Reported entitlement","المستحق المبلغ عنه","150"],["Provider-confirmed issuance","الاسترداد المؤكد من المزود","80"],["Pending issuance","قيد الإصدار","40"],["Under review","قيد المراجعة","30"],["Unknown amounts","حالات مجهولة المبلغ","1"]]){
  await expect(page.locator(".ad-finance-item").filter({hasText:english?label:ar})).toContainText(value);
 }
 await expect(page.locator(".ad-finance-item").filter({hasText:english?"Documented commission paid":"العمولة المحوّلة المثبتة"})).toContainText(english?"Unavailable":"غير متوفر");
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:850});
  expect(await page.locator(".ad-main").evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
 }
});
