import {describe,it,expect,vi,beforeEach} from "vitest";
const mock=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock("@/config/env",()=>({config:()=>({NUITEE_API_KEY:"sand_probe_key"})}));
import {hotelInvoice} from "../src/server/booking/hotel-invoice";

const confirmed={id:"b",kind:"hotels",status:"CONFIRMED",paymentStatus:"CONFIRMED",providerId:"ABCD1234"};
const pdf=()=>new Response(new TextEncoder().encode("%PDF-1.4 invoice body"),{headers:{"content-type":"application/pdf"}});
const capture=async()=>{
 const [url,init]=mock.fetch.mock.calls[0] as [URL,RequestInit];
 return {url:new URL(String(url)),init};
};

beforeEach(()=>{mock.fetch.mockReset();vi.stubGlobal("fetch",mock.fetch);mock.fetch.mockResolvedValue(pdf())});

describe("hotel invoice provider contract",()=>{
 it("uses the documented key query parameter and never sends the key as a header",async()=>{
  await hotelInvoice(confirmed);
  const {url,init}=await capture();
  // Verified against the live service: an X-API-Key variant answers "Project not found".
  expect(url.origin+url.pathname).toBe("https://api.wlbl.cloud/v1/invoices/ABCD1234");
  expect(url.searchParams.get("key")).toBe("sand_probe_key");
  expect(url.searchParams.has("attachment")).toBe(true);
  const sent=JSON.stringify(init.headers??{});
  expect(sent).not.toContain("sand_probe_key");
  expect(sent.toLowerCase()).not.toContain("x-api-key");
 });

 it("fails closed on redirects and never caches the response",async()=>{
  await hotelInvoice(confirmed);
  const {init}=await capture();
  expect(init.redirect).toBe("error");
  expect(init.cache).toBe("no-store");
 });

 it("refuses unconfirmed, unpaid, wrong-kind and malformed provider records",async()=>{
  for(const bad of [{...confirmed,status:"CANCELLED"},{...confirmed,paymentStatus:"PAYMENT_REVIEW"},{...confirmed,kind:"flights"},{...confirmed,providerId:"../etc"},{...confirmed,providerId:null}])
   await expect(hotelInvoice(bad as never)).rejects.toThrow("INVOICE_UNAVAILABLE");
  expect(mock.fetch).not.toHaveBeenCalled();
 });

 it("requires a real PDF payload",async()=>{
  mock.fetch.mockResolvedValue(new Response("<html>not a pdf</html>",{headers:{"content-type":"text/html"}}));
  await expect(hotelInvoice(confirmed)).rejects.toThrow("INVOICE_UNAVAILABLE");
  mock.fetch.mockResolvedValue(new Response(new TextEncoder().encode("<html>"),{headers:{"content-type":"application/pdf"}}));
  await expect(hotelInvoice(confirmed)).rejects.toThrow("INVOICE_UNAVAILABLE");
 });
});
