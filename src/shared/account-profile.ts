export type Profile={firstName?:string;lastName?:string;birthday?:string;phone?:string;gender?:string;passportNumber?:string;passportExpiry?:string;nationality?:string;passportIssueCountry?:string};
export const profileFields=["firstName","lastName","birthday","phone","gender"] as const;
export const passportFields=["passportNumber","passportExpiry","nationality","passportIssueCountry"] as const;

// The API replaces the complete profile; a section save must keep the other section intact.
export function mergeAccountProfile(profile:Profile|undefined,section:"profile"|"passport",form:FormData):Profile{
 const updated:Profile={...profile};
 for(const name of section==="passport"?passportFields:profileFields)updated[name]=String(form.get(name)??"").trim()||undefined;
 return updated;
}
