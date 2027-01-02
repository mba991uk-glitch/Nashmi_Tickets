import {describe,expect,it} from "vitest";
import {fareConditions,fareConditionText} from "@/shared/fare-conditions";
describe("flight review fare conditions",()=>{
 it("folds exact duplicate provider statements into one row per condition",()=>{
  const result=fareConditions({refundable:false,changeable:false,fareMessages:["Non-refundable ticket"," Non-refundable ticket ","Non-changeable ticket","NON‑REFUNDABLE TICKET."]});
  expect(result).toEqual({refund:"prohibited",change:"prohibited",notes:[],expandable:false});
  expect(fareConditionText("refund",result.refund,"ar")).toBe("التذكرة غير قابلة للاسترداد");
  expect(fareConditionText("change",result.change,"en")).toBe("Changes not permitted under this offer");
 });
 it("keeps missing values unknown, and does not infer non-refundable from a boolean restriction",()=>{
  expect(fareConditions({refundable:null})).toEqual({refund:"unknown",change:"unknown",notes:[],expandable:false});
  expect(fareConditions({refundable:false,changeable:true})).toMatchObject({refund:"restricted",change:"allowed"});
  expect(fareConditionText("refund","unknown","ar")).toBe("غير موضح من المزود");
  expect(fareConditions({refundable:null,fareMessages:["Non-refundable ticket"]})).toMatchObject({refund:"prohibited",notes:[]});
 });
 it("keeps original qualifiers and extra notes, rather than interpreting substrings",()=>{
  const notes=["Non-refundable ticket except if the airline cancels.","Changeable ticket with a fee of USD 90.","مهلة التغيير قبل المغادرة"];
  expect(fareConditions({refundable:null,fareMessages:[...notes,notes[0]," "]})).toEqual({refund:"unknown",change:"unknown",notes,expandable:true});
  expect(fareConditions({refundable:null,fareMessages:["Fee applies"]}).expandable).toBe(false);
  expect(fareConditions({refundable:null,fareMessages:["A".repeat(121)]}).expandable).toBe(true);
 });
 it("preserves contradictory statements without making an unsupported promise",()=>{
  expect(fareConditions({refundable:true,changeable:false,fareMessages:["Non-refundable ticket","Changeable ticket"]})).toEqual({refund:"conflict",change:"conflict",notes:["Non-refundable ticket","Changeable ticket"],expandable:false});
  expect(fareConditions({refundable:null,fareMessages:["Refundable ticket","Non-refundable ticket"]})).toMatchObject({refund:"conflict",notes:["Refundable ticket","Non-refundable ticket"]});
  expect(fareConditionText("refund","conflict","en")).toContain("Conflicting");
 });
});
