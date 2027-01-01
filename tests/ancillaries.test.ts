import {describe,it,expect} from "vitest";
import {randomUUID} from "node:crypto";
import {readCatalog,validateSelections,sameSelections,publicExtras,type ExtraState} from "../src/server/booking/ancillaries";
import {normalizeBaggage} from "../src/server/providers/nuitee/search";
const option={serviceId:"provider-private-id",category:"baggage",name:"Additional 23kg",passengerType:"ADT",metadata:{baggage:{bagType:"CHECKED",weightKg:23,maxQuantity:2}},pricing:{display:{amount:30,currency:"USD"}}};
const catalog={groups:[{type:"BAGGAGE",segmentKey:"AMM-IST",services:[option,{...option,serviceId:"bad-price",pricing:{display:{amount:"30",currency:"USD"}}},{...option,serviceId:"seat",category:"seat"},{...option,serviceId:"other-currency",pricing:{display:{amount:30,currency:"EUR"}}}]}]};
function state():ExtraState{return {options:readCatalog(catalog,"USD",randomUUID),passengerTypes:[0,1],selected:[],version:0}}
describe("flight baggage",()=>{
 it("exposes only real priced baggage, never provider service identifiers",()=>{const s=state();expect(s.options).toHaveLength(1);expect(s.options[0].segmentKey).toBe("AMM-IST");expect(publicExtras(s).options[0]).not.toHaveProperty("serviceId")});
 it("validates passenger and quantity against provider catalog",()=>{const s=state(),key=s.options[0].key;expect(validateSelections(s,[{key,passengerIndex:0,quantity:2}])).toEqual([{serviceId:option.serviceId,passengerIndex:0,quantity:2}]);for(const invalid of [{key,passengerIndex:1,quantity:1},{key,passengerIndex:0,quantity:3},{key:"forged",passengerIndex:0,quantity:1}])expect(()=>validateSelections(s,[invalid])).toThrow("EXTRAS_INVALID");expect(()=>validateSelections(s,[{key,passengerIndex:0,quantity:1},{key,passengerIndex:0,quantity:1}])).toThrow()});
 it("clearing all selections produces an actual empty replacement",()=>{const s=state();expect(validateSelections(s,[])).toEqual([]);expect(sameSelections([{key:s.options[0].key,passengerIndex:0,quantity:1}],[])).toBe(false)});
 it("does not claim free or zero baggage when missing",()=>{expect(normalizeBaggage(undefined)).toBeUndefined();expect(normalizeBaggage([{bagType:"CHECKED",weightKg:23}])?.[0].pieces).toBeUndefined();expect(normalizeBaggage([{bagType:"CHECKED",pieces:0}])?.[0].pieces).toBe(0)});
});

describe("seat and bag extras",()=>{
 const seat={serviceId:"seat-a",category:"seat",name:"Seat 14A — Exit Row (AMM→IST)",segmentKey:"seg1",passengerType:"ALL",metadata:{seat:{}},pricing:{display:{amount:48.77,currency:"USD"}}};
 const a={...seat,serviceId:"seat-b",name:"Seat 14B"};
 const ret={...seat,serviceId:"seat-return",segmentKey:"seg2"};
 const make=():ExtraState=>({options:readCatalog({groups:[{category:"seat",services:[seat,a,ret,{...seat,serviceId:"no-segment",segmentKey:undefined},{...seat,serviceId:"wrong-category",category:"meal"},{...seat,serviceId:"unavailable",metadata:{seat:{available:false}}}]},{category:"baggage",services:[option]},{category:"insurance",services:[seat]}]},"USD",randomUUID),passengerTypes:[0,0],selected:[],version:0});
 it("accepts only validated seats and bags and removes private identifiers",()=>{const s=make();expect(s.options.map(o=>o.category)).toEqual(["seat","seat","seat","baggage"]);expect(s.options[0]).toMatchObject({seatNumber:"14A",maxQuantity:1,segmentKey:"seg1"});expect(publicExtras(s).options.every(o=>!("serviceId" in o))).toBe(true)});
 it("rejects two seats for the same passenger/segment or one seat for two passengers",()=>{const s=make();const select=(i:number,p=0,q=1)=>({key:s.options[i].key,passengerIndex:p,quantity:q});expect(()=>validateSelections(s,[select(0),select(1)])).toThrow("EXTRAS_INVALID");expect(()=>validateSelections(s,[select(0),select(0,1)])).toThrow("EXTRAS_INVALID");expect(()=>validateSelections(s,[select(0,0,2)])).toThrow("EXTRAS_INVALID");expect(validateSelections(s,[select(0),select(1,1),select(2),select(3)])).toHaveLength(4)});
});
