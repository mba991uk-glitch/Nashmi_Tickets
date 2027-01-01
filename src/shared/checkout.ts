import {parsePhoneNumberFromString,getCountries,getCountryCallingCode,type CountryCode} from "libphonenumber-js";
import type {ExtrasView,Selection} from "@/server/booking/ancillaries";
import {countryDisplay} from "./destinations";
import type {Lang} from "@/translations";
const codes="AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
export function nationalityOptions(lang:Lang){return codes.map(code=>({code,label:countryDisplay(code,lang)})).sort((a,b)=>a.label.localeCompare(b.label,lang))}
export function parsePhone(value:string){
 const input=value.trim();
 if(!/^\+[\d\s()-]+$/.test(input))return null;
 const phone=parsePhoneNumberFromString(input,{extract:false});
 if(!phone?.isPossible())return null;
 return {phoneCountryCode:"+"+phone.countryCallingCode,phoneNumber:phone.nationalNumber};
}
export function phoneCountries(lang:Lang){return getCountries().map(code=>({code,label:countryDisplay(code,lang),dial:"+"+getCountryCallingCode(code),flag:[...code].map(c=>String.fromCodePoint(127397+c.charCodeAt(0))).join("")})).sort((a,b)=>a.label.localeCompare(b.label,lang))}
export function parseNationalPhone(value:string,country:string){
 const input=value.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
 if(input.startsWith("+"))return parsePhone(input);
 if(!/^[\d\s()-]+$/.test(input)||!getCountries().includes(country as CountryCode))return null;
 const phone=parsePhoneNumberFromString(input,{defaultCountry:country as CountryCode,extract:false});
 if(!phone?.isPossible()||phone.countryCallingCode!==getCountryCallingCode(country as CountryCode))return null;
 return {phoneCountryCode:"+"+phone.countryCallingCode,phoneNumber:phone.nationalNumber};
}
type Option=ExtrasView["options"][number];
// Prefer the provider key, otherwise match a unique comparable bag on the same segment.
function identity(o:Option){if(o.category==="seat")return JSON.stringify(["seat",o.seatNumber,o.segmentKey,o.passengerType]);return JSON.stringify([o.bagType.trim().toLowerCase(),o.weight??null,o.segmentKey??null,o.passengerType,o.weight==null?o.name.trim().toLowerCase():""])}
export function remapBagSelections(old:ExtrasView,next:ExtrasView,draft:Selection[]){
 return draft.flatMap(s=>{
  const before=old.options.find(o=>o.key===s.key);
  if(!before)return [];
  const matches=next.options.filter(o=>identity(o)===identity(before));
  const option=next.options.find(o=>o.key===s.key)??(matches.length===1&&old.options.filter(o=>identity(o)===identity(before)).length===1?matches[0]:undefined);
  return option&&s.quantity<=option.maxQuantity&&s.passengerIndex<next.passengerTypes.length&&(option.passengerType==="ALL"||option.passengerType===["ADT","CHD","INF"][next.passengerTypes[s.passengerIndex]])?[{...s,key:option.key}]:[];
 });
}
