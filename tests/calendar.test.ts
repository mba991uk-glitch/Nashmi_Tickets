import {describe,it,expect} from "vitest";
import {addDays,nightsBetween,monthGrid,moveMonth,dateBounds,selectRange} from "../src/shared/calendar";
describe("local date-only calendar",()=>{
 it("preserves the selected stay when changing departure",()=>expect(selectRange("2027-01-12","2027-01-19","start","2027-01-20",true,false)).toEqual({start:"2027-01-20",end:"2027-01-27"}));
 it("holds the departure fixed when choosing a return",()=>expect(selectRange("2027-01-12","2027-01-19","end","2027-01-25",true,false)).toEqual({start:"2027-01-12",end:"2027-01-25"}));
 it("keeps check-out after check-in for hotels",()=>expect(selectRange("2027-01-12","2027-01-12","start","2027-02-01",true,true)).toEqual({start:"2027-02-01",end:"2027-02-02"}));
 it("does not change the unused return date on a one-way selection",()=>expect(selectRange("2027-01-12","2027-01-19","start","2027-01-20",false,false)).toEqual({start:"2027-01-20",end:"2027-01-19"}));
 it("handles UTC month boundaries",()=>{expect(addDays("2027-01-30",3)).toBe("2027-02-02");expect(nightsBetween("2027-01-30","2027-02-02")).toBe(3)});
 it("constructs leap-month dates and Monday-first offsets",()=>{expect(monthGrid("2028-02").dates).toHaveLength(29);expect(monthGrid("2027-02").offset).toBe(0);expect(monthGrid("2027-01").dates.at(-1)).toBe("2027-01-31")});
 it("navigates months across calendar years",()=>{expect(moveMonth("2027-01",-1)).toBe("2026-12");expect(moveMonth("2027-12",1)).toBe("2028-01")});
 it("prevents past dates and invalid return or checkout dates",()=>{expect(dateBounds("2027-01-01","2027-01-12","2027-01-19","end",true,false).minDate).toBe("2027-01-12");expect(dateBounds("2027-01-01","2027-01-12","2027-01-19","end",true,true).minDate).toBe("2027-01-13")});
});
