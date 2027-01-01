import {describe,expect,it} from "vitest";
import {durationText,journeyMinutes,layoverMinutes} from "@/components/FlightDetails";
import type {Segment} from "@/server/providers/nuitee/types";
const t=(ar:string)=>ar;
const first:Segment={origin:"AMM",destination:"AYT",departure:"2027-01-27T04:50:00",arrival:"2027-01-27T06:55:00",carrier:"Pegasus",flight:"PC1801",direction:"OUTBOUND",minutes:125};
const second:Segment={origin:"AYT",destination:"SAW",departure:"2027-01-27T09:55:00",arrival:"2027-01-27T11:15:00",carrier:"Pegasus",flight:"PC2003",direction:"OUTBOUND",minutes:80};
describe("flight itinerary timeline",()=>{
 it("calculates layover and total journey time",()=>{
  expect(layoverMinutes(first,second)).toBe(180);
  expect(journeyMinutes([first,second])).toBe(385);
 });
 it("uses supplied segment duration rather than local arrival clock difference",()=>{
  expect(journeyMinutes([{...first,minutes:185}])).toBe(185);
  expect(layoverMinutes(first,{...second,origin:"IST"})).toBeNull();
  expect(journeyMinutes([first,{...second,origin:"IST"}])).toBe(0);
 });
 it("formats durations clearly in Arabic",()=>{
  expect(durationText(180,t)).toBe("3 ساعات");
  expect(durationText(385,t)).toBe("6 ساعات و 25 دقيقة");
 });
});
