import {describe,expect,it} from "vitest";
import {checkedSegments,flightMetadata,verifiedFlightDetails} from "@/server/providers/nuitee/flight-model";
import {flightStops,matchingFlightFares,flightCarriers,offerExpired} from "@/shared/flight";
import type {Offer,OfferSummary} from "@/server/providers/nuitee/types";
const raw={originCode:"AMM",destinationCode:"FRA",departureTime:"2027-05-01T10:00:00",arrivalTime:"2027-05-01T14:00:00",direction:"OUTBOUND",segmentKey:"s1",carrier:{marketingCode:"RJ",marketingName:"Royal Jordanian",operatingCode:"LH",operatingName:"Lufthansa"},flight:{marketingNumber:"123",operatingNumber:"456"},duration:{minutes:240},stopCount:0};
const segments=checkedSegments([raw])!;
const summary:OfferSummary={kind:"flights",title:"Royal Jordanian",subtitle:"AMM – FRA",date:"2027-05-01",price:{amount:100,currency:"USD"},refundable:false,segments};
describe("phase 05 flight offer information",()=>{
 it("preserves operating airline and flight and validates actual segments",()=>{
  expect(segments[0]).toMatchObject({carrier:"Royal Jordanian",operatingCarrier:"Lufthansa",operatingFlight:"LH456"});
  expect(flightCarriers(summary)).toEqual(["Royal Jordanian","Lufthansa"]);
  expect(checkedSegments([{...raw,departureTime:"invalid"}])).toBeUndefined();
 });
 it("keeps explicit fare conditions and passenger/segment allowances without inventing unknown values",()=>{
  expect(flightMetadata({fare:{family:"Flex",mixedCabin:true},terms:{refundable:false,changeable:true,summary:[{message:"Fee applies"}]},segmentFares:[{segmentKey:"s1",cabin:"Economy",fareFamily:"Flex"}],baggage:{included:[{bagType:"CHECKED",pieces:1,passengerType:"ADT",segmentKeys:["s1"]}]}})).toMatchObject({fare:{family:"Flex",mixedCabin:true},refundable:false,changeable:true,fareMessages:["Fee applies"],segmentFares:[{segmentKey:"s1",cabin:"Economy",family:"Flex"}],baggage:[{pieces:1,passengerType:"ADT",segmentKeys:["s1"]}]});
  expect(flightMetadata({terms:{}})).toMatchObject({refundable:null,changeable:null});
 });
 it("compares same itinerary fares even with identical baggage",()=>{
  const base:Offer={token:"base",summary};
  const flex:Offer={token:"flex",summary:{...summary,fare:{family:"Flex"},changeable:true}};
  expect(matchingFlightFares(base,[base,flex,{...flex,token:"duplicate"},{token:"another",summary:{...summary,segments:[{...segments[0],flight:"RJ999"}]}}])).toEqual([flex]);
 });
 it("counts technical stops and return connections separately",()=>{
  expect(flightStops([{...segments[0],stopCount:1},{...segments[0],direction:"INBOUND"},{...segments[0],direction:"INBOUND"}])).toBe(2);
 });
 it("rejects expired or incomplete verified itinerary",()=>{
  expect(offerExpired("2020-01-01T00:00:00Z")).toBe(true);
  expect(()=>verifiedFlightDetails(summary,{expiration:"2020-01-01T00:00:00Z"})).toThrow("OFFER_UNAVAILABLE");
  expect(()=>verifiedFlightDetails({...summary,segments:[...segments,{...segments[0],direction:"INBOUND"}]},{segments:[raw]})).toThrow("OFFER_UNAVAILABLE");
  expect(verifiedFlightDetails(summary,{segments:[{...raw,departureTime:"2027-05-01T11:00:00"}],terms:{changeable:true}})).toMatchObject({segments:[{departure:"2027-05-01T11:00:00"}],changeable:true});
 });
});
