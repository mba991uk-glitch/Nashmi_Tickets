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

test("fold and remove current and past bookings from the customer list only",async({page})=>{
 const price={amount:100,currency:"USD"};
 const base={kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",price};
 const current={...base,id:"current",reference:"NOW",summary:{title:"Current flight",date:"2099-01-01",price}};
 const past={...base,id:"past",reference:"OLD",summary:{title:"Past flight",date:"2020-01-01",price}};
 let bookings=[current,past],fail=true;const hidden:string[]=[];
 await page.addInitScript(()=>localStorage.setItem("nt_lang","en"));
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/bookings")return route.fulfill({json:{bookings}});
  if(path==="/api/booking-hide"){const {bookingId}=route.request().postDataJSON();if(fail)return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});hidden.push(bookingId);bookings=bookings.filter(b=>b.id!==bookingId);return route.fulfill({json:{ok:true}})}
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 await page.goto("/my-bookings");
 const cards=page.locator(".booking-status-card");
 await expect(cards).toHaveCount(2);
 const currentCard=cards.nth(0),pastCard=cards.nth(1);
 await currentCard.getByRole("button",{name:"Collapse details"}).click();
 await expect(currentCard.locator(".booking-ticket")).toBeHidden();
 await expect(pastCard.locator(".booking-ticket")).toBeVisible();
 await currentCard.getByRole("button",{name:/Current flight/}).click();
 await expect(currentCard.locator(".booking-ticket")).toBeVisible();
 await pastCard.getByRole("button",{name:"Collapse details"}).click();
 await expect(pastCard.locator(".booking-ticket")).toBeHidden();
 page.once("dialog",d=>d.dismiss());
 await pastCard.getByRole("button",{name:"Remove booking from list"}).click();
 await expect(cards).toHaveCount(2);
 page.once("dialog",d=>d.accept());
 await pastCard.getByRole("button",{name:"Remove booking from list"}).click();
 await expect(pastCard.getByRole("alert")).toBeVisible();
 await expect(cards).toHaveCount(2);
 fail=false;
 page.once("dialog",d=>d.accept());
 await pastCard.getByRole("button",{name:"Remove booking from list"}).click();
 await expect(cards).toHaveCount(1);
 await page.reload();await expect(cards).toHaveCount(1);
 page.once("dialog",d=>d.accept());
 await cards.first().getByRole("button",{name:"Remove booking from list"}).click();
 await expect(page.getByText("No bookings for this email")).toBeVisible();
 expect(hidden).toEqual(["past","current"]);
});

test("account dashboard opens focused sections, preserves stored details and supports both themes",async({page})=>{
 let profile={firstName:"Amir",lastName:"Example",birthday:"1990-05-04",phone:"+962790123456",gender:"M",passportNumber:"P1234567",passportExpiry:"2030-01-02",nationality:"JO",passportIssueCountry:"JO"};
 await page.addInitScript(()=>{localStorage.setItem("nt_lang","en");localStorage.setItem("nt_theme","dark")});
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/account/status")return route.fulfill({json:{mode:"account",email:"long-customer-email-address@example.test",profile}});
  if(path==="/api/account/profile"){profile=route.request().postDataJSON();return route.fulfill({json:{ok:true}})}
  return route.fulfill({status:503,json:{error:"UNAVAILABLE"}});
 });
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:844});await page.goto("/login");
  await expect(page.getByRole("heading",{name:"My account",exact:true})).toBeVisible();
  await expect(page.getByText("Email verified")).toBeVisible();
  await expect(page.getByLabel("Passport number")).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("link",{name:/Personal information/}).click();
 await expect(page.getByRole("heading",{name:"Personal information"})).toBeVisible();
 await page.getByLabel("First name").fill("New name");await page.getByRole("button",{name:"Save changes"}).click();
 await expect(page.getByRole("status").filter({hasText:"Changes saved successfully."})).toBeVisible();
 expect(profile.passportNumber).toBe("P1234567");
 await page.getByRole("link",{name:"Back"}).click();
 await expect(page.getByText("Hello, New name")).toBeVisible();
 await page.getByRole("link",{name:/Travel documents/}).click();
 await page.getByLabel("Passport number").fill("P7654321");await page.getByRole("button",{name:"Save changes"}).click();
 await expect(page.getByRole("status").filter({hasText:"Changes saved successfully."})).toBeVisible();
 expect(profile.firstName).toBe("New name");
 await page.getByRole("link",{name:"Back"}).click();
 await page.getByRole("link",{name:/^Security/}).click();
 await page.getByRole("link",{name:/Change email/}).click();await expect(page.getByLabel("New email")).toBeVisible();
 await expect(page.getByLabel("Current password")).toHaveCount(0);
 await page.getByRole("link",{name:"Back"}).click();
 await page.getByRole("link",{name:/Change password/}).click();await expect(page.getByLabel("Current password")).toBeVisible();
 await page.getByRole("button",{name:"Light mode"}).click();await expect(page.locator("html")).toHaveAttribute("data-theme","light");
 await page.goto("/login#passport");await expect(page.getByLabel("Passport number")).toHaveValue("P7654321");
});
