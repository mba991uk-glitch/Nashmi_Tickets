import {afterEach,describe,expect,it,vi} from "vitest";
import {classifyIntent,inspectPayment,intentId,validPublishableKey,sandboxPublishableKey} from "../src/server/booking/payment-verification";
const price={amount:123.45,currency:"USD"};
const raw={object:"payment_intent",id:"pi_example",amount:12345,currency:"usd",livemode:false,status:"requires_capture"};
afterEach(()=>vi.unstubAllGlobals());
describe("authoritative payment intent reads",()=>{
 it("validates amount, currency, intent identity and environment",()=>{
  expect(classifyIntent(raw,"pi_example",price,true)).toBe("authorized");
  expect(classifyIntent({...raw,amount_capturable:12000},"pi_example",price,true)).toBe("mismatch");
  expect(classifyIntent({...raw,status:"succeeded",amount_received:12000},"pi_example",price,true)).toBe("mismatch");
  for(const delta of [{amount:12344},{currency:"eur"},{livemode:true},{id:"pi_other"},{object:"charge"}])
   expect(classifyIntent({...raw,...delta},"pi_example",price,true)).toBe("mismatch");
 });
 it("distinguishes captured/authorized, decline, action, processing and cancelled",()=>{
  for(const [status,expected] of [["succeeded","authorized"],["requires_payment_method","retryable"],["requires_action","retryable"],["processing","processing"],["canceled","cancelled"],["unknown","unavailable"]])
   expect(classifyIntent({...raw,status},"pi_example",price,true)).toBe(expected);
 });
 it("uses a GET with the original provider intent, no redirect, no POST",async()=>{
  const mock=vi.fn().mockResolvedValue(Response.json(raw));vi.stubGlobal("fetch",mock);
  expect(await inspectPayment("pi_example_secret_value","pk_test_examplekey",price,true)).toBe("authorized");
  const [url,opts]=mock.mock.calls[0];
  expect(url.origin).toBe("https://api.stripe.com");expect(url.pathname).toBe("/v1/payment_intents/pi_example");
  expect(url.searchParams.get("client_secret")).toBe("pi_example_secret_value");expect(opts.method).toBeUndefined();expect(opts.redirect).toBe("error");
 });
 it("fails closed when keys or secrets do not match environment, or transport fails",async()=>{
  const mock=vi.fn().mockRejectedValue(new Error("offline"));vi.stubGlobal("fetch",mock);
  expect(validPublishableKey("pk_live_examplekey",true)).toBe(false);expect(intentId("arbitrary")).toBeNull();
  expect(await inspectPayment("pi_example_secret_value","pk_live_examplekey",price,true)).toBe("unavailable");expect(mock).not.toHaveBeenCalled();
  expect(await inspectPayment("pi_example_secret_value","pk_test_examplekey",price,true)).toBe("unavailable");expect(mock).toHaveBeenCalledTimes(1);
 });
 it("resolves the provider sandbox public key without transmitting credentials",async()=>{
  const mock=vi.fn().mockResolvedValue(Response.json({publicKey:"pk_test_examplekey"}));vi.stubGlobal("fetch",mock);
  expect(await sandboxPublishableKey()).toBe("pk_test_examplekey");
  expect(mock).toHaveBeenCalledWith("https://payment-wrapper.liteapi.travel/config",expect.objectContaining({method:"POST",body:JSON.stringify({publicKey:"sandbox"}),cache:"no-store",redirect:"error"}));
  mock.mockResolvedValueOnce(Response.json({publicKey:"pk_live_examplekey"}));expect(await sandboxPublishableKey()).toBeUndefined();
  mock.mockResolvedValueOnce(new Response("",{status:403}));expect(await sandboxPublishableKey()).toBeUndefined();
 });

});
