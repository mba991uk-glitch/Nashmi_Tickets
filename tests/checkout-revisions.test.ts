import {describe,it,expect} from "vitest";
import {parsePhone,parseNationalPhone,phoneCountries,nationalityOptions,remapBagSelections} from "../src/shared/checkout";
import {requiresPassport} from "../src/server/booking/service";
import {passengerSchema} from "../src/server/providers/nuitee/validation";
import {reconcileCatalog,publicExtras,type ExtraState,type BagOption} from "../src/server/booking/ancillaries";
const bag:BagOption={key:"old",serviceId:"provider-old",name:"Additional 23kg",bagType:"CHECKED",weight:23,segmentKey:"seg1",passengerType:"ADT",maxQuantity:2,price:{amount:30,currency:"USD"}};
describe("checkout revisions",()=>{
 it("parses a single international phone and rejects incomplete or excessive numbers",()=>{
  expect(parsePhone("+962 79 012 3456")).toEqual({phoneCountryCode:"+962",phoneNumber:"790123456"});
  expect(parsePhone("+962790123456")).toEqual({phoneCountryCode:"+962",phoneNumber:"790123456"});
  expect(parsePhone("+4915123456789")).toEqual({phoneCountryCode:"+49",phoneNumber:"15123456789"});
  expect(parsePhone("+962")).toBeNull();expect(parsePhone("+962 123456789012345")).toBeNull();
 });
 it("shows localized country names and sends the ISO code",()=>{expect(nationalityOptions("en")).toContainEqual({code:"JO",label:"Jordan"});expect(nationalityOptions("ar").length).toBe(249)});
 it("requires passport unless provider explicitly says it is optional",()=>{expect(requiresPassport(undefined)).toBe(true);expect(requiresPassport({document:"required"})).toBe(true);expect(requiresPassport({document:"optional"})).toBe(false)});
 it("accepts absent documents for optional routes but not partial documents",()=>{const p={firstName:"Test",lastName:"User",passengerType:0,birthday:"1990-01-01",gender:"M",nationality:"JO"};expect(passengerSchema.safeParse(p).success).toBe(true);expect(passengerSchema.safeParse({...p,documentNumber:"1234567"}).success).toBe(false)});
 it("reconciles a refreshed provider ID/name without duplicating selected baggage",()=>{const s={key:"old",passengerIndex:0,quantity:1};const fresh={...bag,key:"fresh",serviceId:"provider-new",name:"Checked 23 kg"};expect(reconcileCatalog([bag],[fresh],[s])).toEqual([{...fresh,key:"old"}])});
 it("does not display an identical refreshed row alongside the existing bag",()=>{const fresh={...bag,key:"fresh",serviceId:"provider-new"};expect(reconcileCatalog([bag],[{...bag,key:"other"},fresh],[{key:"old",passengerIndex:0,quantity:1}])).toEqual([bag])});
 it("reconciles identical fresh rows when both service IDs change",()=>{const fresh={...bag,key:"fresh",serviceId:"provider-new"};const second={...fresh,key:"second",serviceId:"provider-other"};expect(reconcileCatalog([bag],[fresh,second],[{key:"old",passengerIndex:0,quantity:1}])).toEqual([{...fresh,key:"old"}])});
 it("never merges equal bags on different segments",()=>{const fresh={...bag,key:"fresh",serviceId:"provider-new",segmentKey:"seg2"};expect(reconcileCatalog([bag],[fresh],[{key:"old",passengerIndex:0,quantity:1}])).toHaveLength(2)});
 it("restores selected bags into a replacement prebook draft only when uniquely matched",()=>{const old:ExtraState={options:[bag],passengerTypes:[0],selected:[],version:0};const next:ExtraState={...old,options:[{...bag,key:"new"}],version:1};expect(remapBagSelections(publicExtras(old),publicExtras(next),[{key:"old",passengerIndex:0,quantity:1}])).toEqual([{key:"new",passengerIndex:0,quantity:1}])});
});

it("normalizes national phone numbers and includes international calling code choices",()=>{
 expect(phoneCountries("ar").find(c=>c.code==="JO")).toMatchObject({dial:"+962",flag:"🇯🇴"});
 expect(parseNationalPhone("0790123456","JO")).toEqual({phoneCountryCode:"+962",phoneNumber:"790123456"});
 expect(parseNationalPhone("015123456789","DE")).toEqual({phoneCountryCode:"+49",phoneNumber:"15123456789"});
 expect(parseNationalPhone("٠٧٩٠١٢٣٤٥٦","JO")).toEqual({phoneCountryCode:"+962",phoneNumber:"790123456"});
 expect(parseNationalPhone("+4915123456789","JO")).toEqual({phoneCountryCode:"+49",phoneNumber:"15123456789"});
 expect(parseNationalPhone("","JO")).toBeNull();
 expect(parseNationalPhone("123","XX")).toBeNull();
});
