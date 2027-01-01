import {describe,it,expect,beforeAll,vi} from "vitest";
import {sign,unsign,seal,unseal,hash,checkOrigin,previewAuthorized} from "../src/server/security/session";
import {readOffer} from "../src/server/providers/nuitee/search";
beforeAll(()=>{process.env.SESSION_SECRET="a".repeat(64);process.env.PII_ENCRYPTION_KEY="b".repeat(64)});
describe("security",()=>{
 it("rejects tampered cookie",()=>{const v=sign("session");expect(unsign(v)).toBe("session");expect(unsign(v+"a")).toBeNull()});
 it("encrypts records and authenticates them",async()=>{const value=await seal({data:"private"});expect(value).not.toContain("private");expect(await unseal(value)).toEqual({data:"private"});await expect(unseal(value.slice(0,-5))).rejects.toThrow()});
 it("cannot use a different customer's offer",async()=>{const token=await seal({providerOfferId:"offer",owner:"a",expires:Date.now()+10000});await expect(readOffer(token,"b")).rejects.toThrow("OFFER_UNAVAILABLE");expect((await readOffer(token,"a")).owner).toBe("a")});
 it("blocks third-party write requests",()=>{expect(()=>checkOrigin(new Request("http://localhost:3000/api/x",{headers:{origin:"https://evil.example"}}))).toThrow("ACCESS_DENIED");expect(()=>checkOrigin(new Request("http://localhost:3000/api/x",{headers:{origin:"http://localhost:3000"}}))).not.toThrow()});
});
import {totp} from "../src/server/security/admin";
import {validatePassword} from "../src/server/security/password";
it("requires at least 8 characters with an uppercase letter, a digit and a symbol",()=>{expect(()=>validatePassword("Abcdef1!")).not.toThrow();for(const weak of ["Abcde1!","abcdef1!","Abcdefg!","Abcdef12","Abcdef1 "])expect(()=>validatePassword(weak)).toThrow("WEAK_PASSWORD")});
it("validates the standard TOTP counter vector",()=>expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",1)).toBe("287082"));


it("allows the official domain and the exact legacy origin, but rejects cross-origin writes",()=>{
 vi.stubEnv("APP_URL","https://nashmitickets.com");
 vi.stubEnv("ADDITIONAL_APP_ORIGINS","https://nashmi-tickets-sandbox.dramajo33.workers.dev");
 try{
 const official="https://nashmitickets.com",legacy="https://nashmi-tickets-sandbox.dramajo33.workers.dev";
 const req=(url:string,origin:string)=>new Request(url+"/api/x",{headers:{origin}});
 expect(()=>checkOrigin(req(official,official))).not.toThrow();
 expect(()=>checkOrigin(req(legacy,legacy))).not.toThrow();
 expect(()=>checkOrigin(req(official,legacy))).toThrow("ACCESS_DENIED");
 expect(()=>checkOrigin(req(official,"https://nashmitickets.com.evil.example"))).toThrow("ACCESS_DENIED");
 expect(()=>checkOrigin(new Request(official+"/api/x"))).toThrow("ACCESS_DENIED");
 }finally{vi.unstubAllEnvs()}
});

it("permits public storefront without a preview cookie only with explicit public flag",async()=>{
 vi.stubEnv("APP_URL","https://nashmitickets.com");vi.stubEnv("PUBLIC_SITE_ENABLED","true");vi.stubEnv("PREVIEW_ACCESS_CODE","test-preview-12345678");
 try{expect(await previewAuthorized()).toBe(true);vi.stubEnv("PUBLIC_SITE_ENABLED","false");vi.stubEnv("PREVIEW_ACCESS_CODE","");expect(await previewAuthorized()).toBe(false)}finally{vi.unstubAllEnvs()}
});
