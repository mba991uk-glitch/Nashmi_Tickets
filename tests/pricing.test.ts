import {describe,it,expect} from "vitest";
import {convert,markup,minor,sameMoney} from "../src/server/pricing/money";
describe("pricing",()=>{
 it("rounds JOD to three decimals",()=>expect(minor(11.2345,"JOD")).toBe(11235));
 it("converts daily USD reference rates without touching booking currency",()=>expect(convert({amount:100,currency:"USD"},"JOD",{USD:1,JOD:.709})).toEqual({amount:70.9,currency:"JOD"}));
 it("fails closed when the reference rate is missing",()=>expect(()=>convert({amount:100,currency:"USD"},"JOD",{USD:1})).toThrow());
 it("calculates a configured markup",()=>expect(markup({amount:100,currency:"USD"},7)).toEqual({amount:107,currency:"USD"}));
 it("rejects unsafe markup",()=>expect(()=>markup({amount:100,currency:"USD"},-1)).toThrow());
 it("recognizes changed currency or minor units",()=>{expect(sameMoney({amount:100,currency:"USD"},{amount:100,currency:"JOD"})).toBe(false);expect(sameMoney({amount:1.002,currency:"JOD"},{amount:1.003,currency:"JOD"})).toBe(false)});
});
