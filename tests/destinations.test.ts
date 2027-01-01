import {describe,it,expect} from "vitest";
import {parseAirports,parseCountries,parseCities} from "../src/server/providers/nuitee/destinations";
import {airportChoice,countryChoice,cityChoice,filterChoices,normalizeLocation,countryDisplay} from "../src/shared/destinations";
import {hotelSearch} from "../src/server/providers/nuitee/validation";
describe("worldwide destinations",()=>{
 it("decodes the documented nested airports response and keeps real metropolitan codes",()=>{
  const results=parseAirports({data:[{airports:[{city:"Tokyo",country:"JP",iata:"HND",name:"Haneda Airport",hasAirlineService:true},{city:"Tokyo",country:"JP",iata:"TYO",name:"Tokyo - All Airports",hasAirlineService:false},{city:"Tokyo",country:"JP",iata:"NRT",name:"Narita Airport",hasAirlineService:true},{iata:"INVALID",name:"invalid"},{iata:"HND",name:"duplicate"}]}]});
  expect(results.map(a=>a.code)).toEqual(["TYO","HND","NRT"]);expect(results[0].allAirports).toBe(true);
  expect(airportChoice(results[0],"ar").label).toContain("جميع المطارات");
 });
 it("does not invent results or fail silently on malformed provider response",()=>{expect(parseAirports({data:[{airports:[]}]})).toEqual([]);expect(()=>parseAirports({})).toThrow("PROVIDER_UNAVAILABLE")});
 it("parses countries without hard-coded allowlist and localizes labels",()=>{const rows=parseCountries({data:[{code:"JP",name:"Japan"},{code:"NZ",name:"New Zealand"},{code:"BR",name:"Brazil"},{code:"JP",name:"Japan"},{code:"ABC",name:"Invalid"}]});expect(rows.map(r=>r.code)).toEqual(["JP","NZ","BR"]);expect(countryDisplay("JP","ar")).toBe("اليابان");expect(filterChoices(rows.map(r=>countryChoice(r,"ar")),"new zealand")[0].value).toBe("NZ");});
 it("keeps all valid cities, ignores corrupt records, and deduplicates",()=>expect(parseCities({data:[{city:"Tokyo"},{city:"??"},{city:"Osaka"},{city:"Tokyo"},{city:"São Paulo"},{city:"Y"}]})).toEqual(["Tokyo","Osaka","São Paulo","Y"]));
 it("matches Arabic aliases and accents without converting provider names",()=>{const list=["São Paulo","Tokyo","Osaka","Berlin"].map(s=>cityChoice(s,"ar"));expect(filterChoices(list,"طوكيو")[0].value).toBe("Tokyo");expect(filterChoices(list,"ساو باولو")[0].value).toBe("São Paulo");expect(filterChoices(list,"sao paulo")[0].value).toBe("São Paulo");expect(normalizeLocation("إسطنبول")).toBe(normalizeLocation("اسطنبول"));});
 it("accepts a city outside the previous country list",()=>{expect(hotelSearch.safeParse({kind:"hotels",country:"NZ",city:"Auckland",date:"2099-01-01",checkout:"2099-01-03",currency:"JOD",language:"ar",adults:1,rooms:1}).success).toBe(true)});
});
