import {test,expect} from "@playwright/test";

for(const english of [false,true])test((english?"English":"Arabic")+" cancellation keeps money visible and requires consent on a narrow phone",async({page})=>{
 await page.setViewportSize({width:320,height:740});
 const paid={amount:100,currency:"JOD"};
 const booking={id:"test",kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",price:paid,summary:{title:"Test",date:"2027-04-15"}};
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/bookings")return route.fulfill({json:{bookings:[booking]}});
  if(path==="/api/cancel-quote")return route.fulfill({json:{paid,refund:{...paid,amount:80},penalty:{...paid,amount:20},eligibility:"partial",destination:"original_payment",expiresAt:Date.now()+120000,token:"test"}});
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/my-bookings");
 if(english)await page.getByRole("button",{name:"English",exact:true}).click();
 await page.getByText(english?"Review cancellation":"عرض شروط الإلغاء").click();
 const panel=page.locator(".cancel-review");
 await expect(panel.locator("dd")).toHaveCount(3);
 await expect(panel).toContainText(english?"Partially refundable":"قابلة للاسترداد جزئيًا");
 const submit=panel.getByText(english?"Confirm cancellation":"تأكيد إلغاء الحجز");
 await expect(submit).toBeDisabled();
 await panel.getByRole("checkbox").check();
 await expect(submit).toBeEnabled();
 for(const theme of ["dark","light"]){
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
  expect(await panel.evaluate(el=>[el,...el.querySelectorAll("dd,button")].every(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth&&e.scrollWidth<=e.clientWidth+1))).toBe(true);
 }
});
