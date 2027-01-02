import {describe,it,expect} from "vitest";
import {mergeAccountProfile} from "@/shared/account-profile";

const personal={firstName:"Amir",lastName:"Example",phone:"+962790123456",birthday:"1990-05-04",gender:"M"};
const passport={passportNumber:"T1234567",passportExpiry:"2030-01-02",nationality:"JO",passportIssueCountry:"JO"};
const profile={...personal,...passport};
function form(values:Record<string,string>){const data=new FormData();for(const [k,v] of Object.entries(values))data.set(k,v);return data}
describe("independent account profile sections",()=>{
 it("preserves passport details when editing personal data",()=>{
  expect(mergeAccountProfile(profile,"profile",form({...personal,firstName:" New "}))).toEqual({...profile,firstName:"New"});
  expect(profile.firstName).toBe("Amir");
 });
 it("preserves personal data when editing travel documents",()=>{
  expect(mergeAccountProfile(profile,"passport",form({...passport,passportNumber:"P9876543"}))).toEqual({...profile,passportNumber:"P9876543"});
 });
 it("clears only fields intentionally left empty in the active section",()=>{
  expect(JSON.parse(JSON.stringify(mergeAccountProfile(profile,"passport",form({...passport,passportNumber:"",passportExpiry:""}))))).toEqual({...personal,nationality:"JO",passportIssueCountry:"JO"});
 });
 it("does not copy unexpected form fields or overwrite the other section",()=>{
  expect(mergeAccountProfile(profile,"profile",form({...personal,passportNumber:"OTHER",unexpected:"value"}))).toEqual(profile);
 });
});
