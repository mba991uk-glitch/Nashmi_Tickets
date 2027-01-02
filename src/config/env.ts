import { z } from "zod";
const envSchema = z.object({
 NUITEE_API_KEY:z.string().optional(), NUITEE_STRIPE_PUBLISHABLE_KEY:z.string().optional(), DATABASE_URL:z.string().optional(), SESSION_SECRET:z.string().min(32).optional(),
 PII_ENCRYPTION_KEY:z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(), PREVIEW_ACCESS_CODE:z.string().min(12).optional(), PUBLIC_SITE_ENABLED:z.enum(["true","false"]).default("false"),
 APP_URL:z.string().url().default("http://localhost:3000"), ADDITIONAL_APP_ORIGINS:z.string().optional(), MARKUP_PERCENT:z.coerce.number().min(0).max(50).default(7),
 LIVE_BOOKING_ENABLED:z.enum(["true","false"]).default("false"), NUITEE_SERVICING_ENABLED:z.enum(["true","false"]).default("true"), NUITEE_EXTRA_PAYMENTS_ENABLED:z.enum(["true","false"]).default("true"), SUPPORT_EMAIL:z.string().email().default("support@nashmitickets.com"), FLIGHTS_ENABLED:z.enum(["true","false"]).default("true"),
 HOTELS_ENABLED:z.enum(["true","false"]).default("true"), ADVENTURES_ENABLED:z.enum(["true","false"]).default("false"),
 RESEND_API_KEY:z.string().optional(), EMAIL_FROM:z.string().optional(), ADMIN_ACCESS_HASH:z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(), ADMIN_TOTP_SECRET:z.string().regex(/^[A-Z2-7]{20,128}$/).optional()
});
export type Settings=z.infer<typeof envSchema>&{sandbox:boolean;bookingAllowed:boolean};
let cached:{key:string;value:Settings}|undefined;
export function config():Settings{
 const raw=Object.fromEntries(Object.entries(process.env).filter(([,v])=>v!==""));
 // Keyed on the source values: a changed environment is still re-read, while a request
 // that reads configuration dozens of times pays for schema validation once.
 const key=JSON.stringify(raw);
 if(cached?.key===key)return cached.value;
 const settings=envSchema.parse(raw);
 const sandbox=settings.NUITEE_API_KEY?.startsWith("sand_") ?? false;
 const value={...settings,sandbox,bookingAllowed: sandbox || settings.LIVE_BOOKING_ENABLED==="true"};
 cached={key,value};
 return value;
}
