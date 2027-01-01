import {test,expect} from "@playwright/test";
test("guest can browse, bookings are gated, and email/password and OTP access are separate",async({page})=>{
 let mode="guest";
 await page.route("**/api/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/account/status")return route.fulfill({json:{mode,email:mode==="account"?"customer@example.test":undefined}});
  if(path==="/api/bookings")return mode==="guest"?route.fulfill({status:401,json:{error:"AUTH_REQUIRED"}}):route.fulfill({json:{bookings:[]}});
  if(path==="/api/account/login"){mode="account";return route.fulfill({json:{ok:true}})}
  if(path==="/api/account/logout"){mode="guest";return route.fulfill({json:{ok:true}})}
  if(path==="/api/otp")return route.fulfill({json:{ok:true}});
  if(path==="/api/otp-verify"){mode="otp";return route.fulfill({json:{ok:true}})}
  return route.continue()
 });
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});await page.goto("/");await expect(page.getByRole("link",{name:"تسجيل الدخول",exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 await page.setViewportSize({width:390,height:844});
 await page.goto("/my-bookings");await expect(page.getByRole("heading",{name:"الدخول دون حساب"})).toBeVisible();await expect(page.getByRole("heading",{name:"تسجيل الدخول"})).toBeVisible();
 const account=page.locator(".customer-account-card");await account.getByLabel("البريد الإلكتروني").fill("customer@example.test");await account.getByLabel("كلمة المرور").fill("this is a long password");await account.getByRole("button",{name:"دخول",exact:true}).click();
 await expect(page.getByText("لا توجد حجوزات لهذا البريد")).toBeVisible();await page.getByRole("button",{name:"تسجيل الخروج"}).click();
 const otp=page.locator("form.login-card");await otp.getByLabel("البريد الإلكتروني").fill("customer@example.test");await otp.getByRole("button",{name:"إرسال رمز الدخول"}).click();await otp.getByLabel("رمز التحقق").fill("123456");await otp.getByRole("button",{name:"تحقق",exact:true}).click();await expect(page.getByText("لا توجد حجوزات لهذا البريد")).toBeVisible();
});
