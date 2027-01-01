import {describe,it,expect,vi} from "vitest";
import {adminOriginRedirect} from "../src/admin-origin";
import {checkOrigin} from "../src/server/security/session";
describe("isolated admin PWA origin",()=>{
 it("moves only the administrative entry and retains deep links",()=>{
  expect(adminOriginRedirect(new URL("https://nashmitickets.com/admin?tab=bookings"),"GET")?.href).toBe("https://admin.nashmitickets.com/admin?tab=bookings");
  expect(adminOriginRedirect(new URL("https://admin.nashmitickets.com/"),"GET")?.href).toBe("https://admin.nashmitickets.com/admin");
  for(const path of ["/","/flights","/manifest.webmanifest","/api/admin/me"])expect(adminOriginRedirect(new URL("https://nashmitickets.com"+path),"GET")).toBeNull();
  expect(adminOriginRedirect(new URL("https://admin.nashmitickets.com/admin"),"GET")).toBeNull();
  expect(adminOriginRedirect(new URL("https://nashmitickets.com/admin"),"POST")).toBeNull();
  expect(adminOriginRedirect(new URL("http://localhost:3000/admin"),"GET")).toBeNull();
 });
 it("allows same-origin admin writes but not cross-origin writes",()=>{
  vi.stubEnv("APP_URL","https://nashmitickets.com");
  vi.stubEnv("ADDITIONAL_APP_ORIGINS","https://admin.nashmitickets.com,https://nashmi-tickets-sandbox.dramajo33.workers.dev");
  try{
   const url="https://admin.nashmitickets.com/api/admin/login";
   expect(()=>checkOrigin(new Request(url,{method:"POST",headers:{origin:"https://admin.nashmitickets.com"}}))).not.toThrow();
   expect(()=>checkOrigin(new Request(url,{method:"POST",headers:{origin:"https://nashmitickets.com"}}))).toThrow("ACCESS_DENIED");
  }finally{vi.unstubAllEnvs()}
 });
});
