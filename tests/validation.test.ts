import {describe,it,expect} from "vitest";
import {searchSchema,checkoutSchema} from "../src/server/providers/nuitee/validation";
const date=new Date(Date.now()+20*86400000).toISOString().slice(0,10);
const flight={kind:"flights",date,origin:"AMM",destination:"IST",adults:1,currency:"JOD"};
describe("search validation",()=>{
 it("accepts valid one-way request",()=>expect(searchSchema.safeParse(flight).success).toBe(true));
 it("rejects same airport",()=>expect(searchSchema.safeParse({...flight,destination:"AMM"}).success).toBe(false));
 it("rejects past departure",()=>expect(searchSchema.safeParse({...flight,date:"2000-01-01"}).success).toBe(false));
 it("rejects more infants than adults",()=>expect(searchSchema.safeParse({...flight,infants:2}).success).toBe(false));
 it("rejects checkout before checkin",()=>expect(searchSchema.safeParse({kind:"hotels",date,checkout:"2000-01-01",city:"Istanbul",country:"TR",adults:1,rooms:1,currency:"USD"}).success).toBe(false));
 it("checks explicitly accepted price",()=>expect(checkoutSchema.safeParse({offerToken:"x".repeat(20),accepted:false,contact:{firstName:"Elena",lastName:"Martinez",email:"sample@example.com",phoneCountryCode:"+962",phoneNumber:"790000000"}}).success).toBe(false));
});
