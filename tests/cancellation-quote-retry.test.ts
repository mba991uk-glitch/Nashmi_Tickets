import {describe,it,expect,vi,afterEach} from "vitest";
import {provider,isCancellationQuoteRead,retryCancellationQuoteStatus} from "../src/server/providers/nuitee/client";
vi.mock("@/config/env",()=>({config:()=>({NUITEE_API_KEY:"test-only"})}));
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
describe("cancellation quote retry policy",()=>{
 it("only retries reads of flight cancellation quotes",()=>{
  const path="/flights/bookings/booking-id/cancellations";
  expect(isCancellationQuoteRead(path,"GET")).toBe(true);
  expect(isCancellationQuoteRead(path,"POST")).toBe(false);
  expect(isCancellationQuoteRead("/flights/bookings/booking-id","GET")).toBe(false);
  expect(isCancellationQuoteRead("/bookings/booking-id","PUT")).toBe(false);
 });
 it("retries temporary upstream errors, not throttling or refusal",()=>{
  for(const status of [408,500,502,503,504])expect(retryCancellationQuoteStatus(status)).toBe(true);
  for(const status of [400,401,403,404,409,422,429])expect(retryCancellationQuoteStatus(status)).toBe(false);
 });
});

it("recovers a read after temporary HTTP 500 and never repeats a write",async()=>{
 vi.useFakeTimers();
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({error:{code:50001}},{status:500})).mockResolvedValueOnce(Response.json({data:[{confidence:"confirmed"}]}));
 vi.stubGlobal("fetch",fetcher);
 const path="/flights/bookings/booking-id/cancellations";
 const pending=provider(path);await vi.runAllTimersAsync();expect(await pending).toEqual({data:[{confidence:"confirmed"}]});
 expect(fetcher).toHaveBeenCalledTimes(2);
 fetcher.mockReset();fetcher.mockResolvedValue(Response.json({error:{code:50001}},{status:500}));
 await expect(provider(path,undefined,{method:"POST"})).rejects.toThrow("PROVIDER_UNAVAILABLE");
 expect(fetcher).toHaveBeenCalledTimes(1);
});
