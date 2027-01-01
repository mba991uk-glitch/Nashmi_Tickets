import {test,expect} from "@playwright/test";
for(const lang of ["ar","en"])for(const theme of ["light","dark"])test(`passengers ${lang} ${theme} responsive and passport fields`,async({page})=>{
 const summary={kind:"flights",title:"ND",subtitle:"AMM → IST",date:"2027-06-01",price:{amount:100,currency:"USD"},passportRequired:true,refundable:false,stops:0,minutes:120,segments:[]};
 await page.addInitScript(({lang,theme})=>{localStorage.setItem("nt_lang",lang);localStorage.setItem("nt_theme",theme)},{lang,theme});
 await page.route("**/api/**",route=>{const p=new URL(route.request().url()).pathname;return route.fulfill(p.endsWith("/search")?{json:{offers:[{token:"passenger-test",summary}]}}:p.endsWith("/verify")?{json:{summary,offerToken:"passenger-test"}}:{status:503,json:{error:"UNAVAILABLE"}})});
 await page.goto("/");
 await page.getByRole("button",{name:lang==="ar"?"ابحث عن الرحلات":"Search flights",exact:true}).click();
 await page.locator(".jet-flight-ticket").first().getByRole("button",{name:lang==="ar"?"عرض تفاصيل الرحلة":"View flight details"}).click();
 await page.getByRole("button",{name:lang==="ar"?"المتابعة إلى بيانات المسافرين":"Continue to traveller details"}).click();
 const modal=page.locator(".flight-passengers");
 await expect(modal.locator(".passport-card")).toHaveCount(1);
 await expect(modal.locator('[name="phone"]')).toHaveValue("");
 await expect(modal.locator('[name="phoneCountry"] option')).toHaveCount(245);
 await expect(modal.locator(".checkout-steps .active")).toHaveAttribute("aria-current","step");
 for(const width of [320,360,390,430,760,1440]){
  await page.setViewportSize({width,height:900});
  const result=await modal.evaluate(e=>({overflow:e.scrollWidth>e.clientWidth+1,fit:[...e.querySelectorAll("input:not([type=checkbox]),select,.passenger-contact,.passenger-card,.passport-card,.passenger-phone")].every(x=>{const r=x.getBoundingClientRect(),m=e.getBoundingClientRect();return r.left>=m.left-1&&r.right<=m.right+1}),photo:getComputedStyle(e.querySelector(".modal-header")!,"::before").backgroundImage}));
  expect(result.overflow||!result.fit,JSON.stringify({width,lang,theme,result})).toBe(false);expect(result.photo).toContain("/cards/passengers.webp");
 }
 await page.setViewportSize({width:390,height:900});
 await page.screenshot({path:`/tmp/nt-passenger-${lang}-${theme}.png`});
 await modal.locator(".passport-card").scrollIntoViewIfNeeded();
 await page.screenshot({path:`/tmp/nt-passport-${lang}-${theme}.png`});
});
