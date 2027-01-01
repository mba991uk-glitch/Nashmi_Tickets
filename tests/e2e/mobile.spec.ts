import {test,expect} from "@playwright/test";
test("protected site, Arabic first, English and selectable currencies, live service navigation",async({page})=>{
 await page.goto("/");
 const access=process.env.TEST_ACCESS_CODE;
 if(await page.getByLabel("رمز الوصول").isVisible()){expect(access).toBeTruthy();await page.getByLabel("رمز الوصول").fill(access!);await page.getByRole("button",{name:"دخول",exact:true}).click()}
 await expect(page.getByRole("heading",{level:1})).toContainText("إلى أين نسافر");
 await expect(page.locator("html")).toHaveAttribute("data-theme","light");
 await page.getByRole("button",{name:"الوضع الغامق"}).click();
 await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
 await page.reload();
 await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
 await page.getByRole("button",{name:"الوضع الفاتح"}).click();
 await expect(page.locator(".jet-brand").first()).toHaveAccessibleName("Nashmi Tickets");
 const size=page.viewportSize();
 if(size&&size.width<=760){
  await expect(page.locator(".jet-dock")).toBeVisible();
  const fields=await page.locator(".flight-route .location-trigger").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
  expect(fields[1]).toBeGreaterThan(fields[0]);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 const calendarRequests:string[]=[];
 page.on("request",r=>{if(/\/api\/(calendar-price[s]?|search)(?:\?|$)/.test(r.url()))calendarRequests.push(r.url())});
 await page.locator(".nt-date-trigger").first().click();
 await expect(page.getByRole("dialog")).toBeVisible();
 await expect(page.locator(".nt-calendar-days button").first()).toBeVisible();
 await expect(page.locator(".nt-calendar-days button small")).toHaveCount(0);
 await expect(page.locator(".nt-calendar-days [data-price]")).toHaveCount(0);
 await page.getByRole("button",{name:"الشهر التالي",exact:true}).click();
 await page.getByRole("button",{name:"الشهر السابق",exact:true}).click();
 expect(calendarRequests).toEqual([]);
 await page.getByRole("button",{name:"إغلاق",exact:true}).click();
 await page.getByRole("button",{name:"English",exact:true}).click();
 await expect(page.getByRole("heading",{level:1})).toContainText("Where to next");
 await page.getByLabel("Currency").selectOption("EUR");
 await expect(page.getByLabel("Currency")).toHaveValue("EUR");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole("button",{name:"Adventure",exact:true}).click();
 await expect(page.getByText("This service is currently unavailable for booking.")).toBeVisible();
 await expect(page.locator("html")).toHaveAttribute("dir","ltr");
});
