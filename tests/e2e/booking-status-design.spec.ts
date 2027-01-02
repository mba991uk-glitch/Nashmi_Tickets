import {test,expect} from "@playwright/test";
for(const english of [false,true])test((english?"English":"Arabic")+" booking receipt and cancellation tracking stay truthful and fit",async({page})=>{
 const paid={amount:653.69,currency:"USD"},refund={amount:76.36,currency:"USD"},penalty={amount:534.56,currency:"USD"};
 const original={id:"test",kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",reference:"VMXJRN",price:{amount:463.466,currency:"JOD"},summary:{title:"ND",subtitle:"AMM → CDG",date:"2027-01-14"},confirmationEmailSent:true};
 const quote={paid,refund,penalty,eligibility:"partial",destination:"original_payment",expiresAt:Date.now()+240000,token:"test"};
 const cancelled={...original,status:"CANCELLED",paymentStatus:"REFUND_REVIEW",cancellation:{quote,requestedAt:"2026-12-31T02:05:30Z",confirmedAt:"2026-12-31T02:05:31Z",final:{refund,penalty,destination:"original_payment"}}};
 let emailSent=true,refreshCount=0;
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/finalize")return route.fulfill({json:{...original,confirmationEmailSent:emailSent}});
  if(path==="/api/cancel-quote")return route.fulfill({json:quote});
  if(path==="/api/cancel")return route.fulfill({json:cancelled});
  if(path==="/api/refresh")return route.fulfill({json:++refreshCount===1?{...cancelled,paymentStatus:"REFUND_REVIEW",cancellation:{...cancelled.cancellation,transferred:{...refund,amount:50}}}:{...cancelled,paymentStatus:"REFUND_ISSUED",cancellation:{...cancelled.cancellation,transferred:refund,refundIssuedAt:"2026-12-31T02:06:00Z",attention:null}}});
  if(path==="/api/bookings")return route.fulfill({json:{bookings:[{...original,confirmationEmailSent:true}]}});
  if(path==="/api/booking")return route.fulfill({json:{...original,confirmationEmailSent:emailSent}});
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/payment-return?id=test");
 if(english)await page.getByRole("button",{name:"English",exact:true}).click();
 await expect(page.locator(".booking-success")).toBeVisible();
 await expect(page.locator(".booking-email-notice")).toContainText(english?"Your confirmation email has been sent":"تم إرسال رسالة التأكيد");
 await expect(page.locator(".booking-ticket-route")).toContainText("AMM");
 await expect(page.locator(".booking-ticket")).toContainText("VMXJRN");
 await page.getByText(english?"Review cancellation":"عرض شروط الإلغاء",{exact:true}).click();
 const panel=page.locator(".cancel-review");
 await expect(panel.locator("dd")).toHaveCount(3);
 await expect(panel.locator("dd").last()).toContainText("76.36");
 const submit=panel.getByText(english?"Confirm cancellation":"تأكيد إلغاء الحجز");
 await expect(submit).toBeDisabled();
 for(const width of [320,390,430,760,1440]){
  await page.setViewportSize({width,height:850});
  for(const theme of ["dark","light"]){
   await page.locator("html").evaluate((el,t)=>el.setAttribute("data-theme",t),theme);
   expect(await page.locator(".booking-status-page").evaluate(el=>[el,...el.querySelectorAll(".booking-ticket,.cancel-review,.cancel-amounts,dd,button")].every(e=>e.getBoundingClientRect().left>=-1&&e.getBoundingClientRect().right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+2))).toBe(true);
  }
 }
 await page.setViewportSize({width:390,height:850});
 await panel.getByRole("checkbox").check();await submit.click();
 const progress=page.locator(".cancel-progress");
 await expect(progress.locator("li.complete")).toHaveCount(3);
 await expect(progress.locator(".cancel-status-note")).toContainText(english?"Transfer has not been confirmed":"لم يتأكد تحويله بعد");
 await expect(page.locator(".booking-success")).toHaveCount(0);
 await progress.getByRole("button",{name:english?"Refresh status":"تحديث الحالة"}).click();
 await expect(progress.locator("li.complete")).toHaveCount(3);
 await expect(progress).toContainText(english?"Refund transfer reported by provider":"حوالة الاسترداد المبلغ عنها من المزود");
 await progress.getByRole("button",{name:english?"Refresh status":"تحديث الحالة"}).click();
 await expect(progress.locator("li.complete")).toHaveCount(4);
 emailSent=false;await page.goto("/payment-return?id=test");
 await expect(page.locator(".booking-email-notice")).toHaveClass(/email-awaiting/);
 await expect(page.locator(".booking-email-notice")).not.toContainText(english?"Your confirmation email has been sent":"تم إرسال رسالة التأكيد");
 emailSent=true;
 await expect(page.locator(".booking-email-notice")).toContainText(english?"Your confirmation email has been sent":"تم إرسال رسالة التأكيد",{timeout:20000});
 await page.goto("/my-bookings");
 await expect(page.locator(".booking-ticket")).toBeVisible();
 await expect(page.locator(".booking-email-notice")).toHaveCount(0);
});
