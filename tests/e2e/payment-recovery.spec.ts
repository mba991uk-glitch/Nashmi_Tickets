import {test,expect} from "@playwright/test";
const price={amount:99,currency:"USD"};
const base={id:"test-recovery",kind:"flights",status:"PAYMENT_PENDING",paymentStatus:"AWAITING_CUSTOMER",ticketStatus:"NOT_ISSUED",reference:null,price,summary:{title:"Air",subtitle:"AMM → IST",date:"2027-01-14"},expiresAt:new Date(Date.now()+300000).toISOString(),paymentRevision:"a".repeat(64),refund:null};
test("uncertain payment remains visible and cannot open a new payment widget",async({page})=>{
 await page.addInitScript(()=>localStorage.setItem("nt_lang","en"));
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/finalize"||path==="/api/refresh")return route.fulfill({json:{...base,paymentStatus:"PAYMENT_REVIEW"}});
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/payment-return?id=test-recovery&payment_intent_client_secret=fake");
 await expect(page.getByText("The payment outcome needs review.",{exact:false})).toBeVisible();
 await expect(page.getByRole("button",{name:"Continue payment"})).toHaveCount(0);
 await expect(page.locator(".booking-success")).toHaveCount(0);
 await expect(page).toHaveURL(/\/payment-return\?id=test-recovery$/);
});
test("resuming an authorized checkout navigates to verification rather than loading the payment widget",async({page})=>{
 await page.addInitScript(()=>localStorage.setItem("nt_lang","en"));
 let opened=0;
 await page.route("https://payment-wrapper.liteapi.travel/**",route=>route.fulfill({contentType:"application/javascript",body:'window.LiteAPIPayment=class{handlePayment(){document.body.dataset.paymentOpened="true"}}'}));
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/bookings")return route.fulfill({json:{bookings:[base]}});
  if(path==="/api/payment"){opened++;return route.fulfill({json:{resumeStatus:true}})}
  if(path==="/api/finalize")return route.fulfill({json:{...base,status:"BOOKING_PENDING",paymentStatus:"VERIFYING"}});
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/my-bookings");
 await page.getByRole("button",{name:"Continue payment"}).click();
 await page.getByRole("button",{name:"Pay now"}).click();
 await expect(page).toHaveURL(/\/payment-return\?id=test-recovery$/);
 await expect(page.getByText("Do not pay again",{exact:false})).toBeVisible();
 expect(opened).toBe(1);
 await expect(page.locator("body")).not.toHaveAttribute("data-payment-opened","true");
});
