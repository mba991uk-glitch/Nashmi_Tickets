import {test,expect} from "@playwright/test";

test("Illustrated service cards load and preserve navigation in both languages",async({page})=>{
 await page.route("**/api/**",route=>route.abort());
 await page.setViewportSize({width:390,height:844});
 await page.goto("/");
 const cards=page.locator(".jet-services .jet-service-card");
 await expect(cards).toHaveCount(4);
 for(const name of ["flights","hotels","adventures"]){
  const card=cards.filter({has:page.locator(".jet-service-icon")}).and(page.locator(`[data-service="${name}"]`));
  await expect(card).toBeVisible();
  const path=await card.evaluate(e=>getComputedStyle(e,"::before").backgroundImage);
  expect(path).toContain(`/cards/${name}.webp`);
  const response=await page.request.get(`/cards/${name}.webp`);
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-type"]).toContain("image/webp");
 }
 await cards.filter({hasText:"الفنادق"}).click();
 await expect(page.getByRole("heading",{level:1})).toContainText("أين تودّ الإقامة؟");
 await cards.filter({hasText:"الطيران"}).click();
 await expect(page.getByRole("heading",{level:1})).toContainText("إلى أين نسافر؟");
 await page.getByRole("button",{name:"English",exact:true}).click();
 await expect(page.locator("html")).toHaveAttribute("dir","ltr");
 await cards.filter({hasText:"Coming soon"}).click();
 await expect(page.getByText("This service is currently unavailable for booking.")).toBeVisible();
 await page.setViewportSize({width:1440,height:900});
 await expect(cards).toHaveCount(4);
 await expect(page.locator('.jet-service-card[data-service="bookings"]')).toHaveAttribute("href","/my-bookings");
});

// The booking card and the three service cards must always use identical dimensions.
for(const lang of ["ar","en"])test(`All four home cards are equal in ${lang} at mobile, tablet and desktop widths`,async({page})=>{
 await page.route("**/api/**",route=>route.abort());
 await page.addInitScript(l=>localStorage.setItem("nt_lang",l),lang);
 await page.goto("/");
 await expect(page.locator("html")).toHaveAttribute("dir",lang==="ar"?"rtl":"ltr");
 const cards=page.locator(".jet-services .jet-service-card");
 await expect(cards).toHaveCount(4);
 for(const width of [320,390,760,768,1024,1440]){
  await page.setViewportSize({width,height:900});
  const result=await cards.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();const icon=el.querySelector(".jet-service-icon")!.getBoundingClientRect();return {width:r.width,height:r.height,x:r.x,y:r.y,iconWidth:icon.width,iconHeight:icon.height,overflow:el.scrollWidth>el.clientWidth||el.scrollHeight>el.clientHeight};}));
  expect(Math.max(...result.map(r=>r.width))-Math.min(...result.map(r=>r.width))).toBeLessThan(1);
  expect(Math.max(...result.map(r=>r.height))-Math.min(...result.map(r=>r.height))).toBeLessThan(1);
  expect(result.every(r=>!r.overflow&&r.iconWidth===result[0].iconWidth&&r.iconHeight===result[0].iconHeight)).toBeTruthy();
  if(width<=760){const gaps=result.slice(1).map((r,i)=>r.y-(result[i].y+result[i].height));expect(Math.max(...gaps)-Math.min(...gaps)).toBeLessThan(1);expect(gaps.every(g=>Math.abs(g-8)<1)).toBeTruthy();}
  else{expect(new Set(result.map(r=>Math.round(r.y))).size).toBe(2);}
 }
});
