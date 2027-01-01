import {z} from "zod";
import {currencies} from "@/server/pricing/money";
const safeText=(max:number)=>z.string().trim().max(max).refine(v=>!/(\b(?:nuit[ée]e|sandbox|demo|preview)\b|تجرب(?:ة|ات|يبي)|معاينة)/i.test(v));
export const contentPages=["about","contact","faq","terms","privacy","refund-policy","cookies"] as const;
export const pageTextSchema=z.object({ar:safeText(12000),en:safeText(12000)}).refine(p=>!!p.ar===!!p.en);
export const destinationSchema=z.object({code:z.string().regex(/^[A-Z]{3}$/),ar:safeText(70).min(1),en:safeText(70).min(1)});
export const marginPercent=z.number().min(0).max(50).multipleOf(.01);
export const serviceMarkupsSchema=z.object({flights:marginPercent.optional(),hotels:marginPercent.optional(),bags:marginPercent.optional(),seats:marginPercent.optional(),adventures:marginPercent.optional()});
export type ServiceMarkups=z.infer<typeof serviceMarkupsSchema>;
export const settingsSchema=z.object({
 markup:marginPercent,
 serviceMarkups:serviceMarkupsSchema.optional(),
 flights:z.boolean(),hotels:z.boolean(),adventures:z.literal(false),
 currencies:z.array(z.enum(currencies)).min(1).max(currencies.length).refine(v=>new Set(v).size===v.length),
 defaultCurrency:z.enum(currencies),defaultLanguage:z.enum(["ar","en"]),
 company:safeText(100),supportEmail:z.union([z.literal(""),z.email().max(254)]),phone:safeText(35),address:safeText(250),
 pages:z.partialRecord(z.enum(contentPages),pageTextSchema),
 destinations:z.array(destinationSchema).max(16).refine(d=>new Set(d.map(x=>x.code)).size===d.length)
}).refine(v=>v.currencies.includes(v.defaultCurrency),{message:"Default currency must be enabled"});
export type SiteSettings=z.infer<typeof settingsSchema>;
export const defaultDestinations=[
 {code:"AMM",ar:"عمّان",en:"Amman"},{code:"IST",ar:"إسطنبول",en:"Istanbul"},{code:"DXB",ar:"دبي",en:"Dubai"},{code:"CAI",ar:"القاهرة",en:"Cairo"},{code:"LHR",ar:"لندن",en:"London"},{code:"FRA",ar:"فرانكفورت",en:"Frankfurt"},{code:"JED",ar:"جدة",en:"Jeddah"},{code:"CDG",ar:"باريس",en:"Paris"},{code:"DOH",ar:"الدوحة",en:"Doha"},{code:"RUH",ar:"الرياض",en:"Riyadh"}
];
