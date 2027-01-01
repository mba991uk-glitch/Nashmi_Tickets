import { z } from "zod";
const envSchema = z.object({
 NUITEE_API_KEY:z.string().optional(), NUITEE_STRIPE_PUBLISHABLE_KEY:z.string().optional(), DATABASE_URL:z.string().optional(), SESSION_SECRET:z.string().min(32).optional(),
 PII_ENCRYPTION_KEY:z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(), PREVIEW_ACCESS_CODE:z.string().min(12).optional(), PUBLIC_SITE_ENABLED:z.enum(["true","false"]).default("false"),
 APP_URL:z.string().url().default("http://localhost:3000"), ADDITIONAL_APP_ORIGINS:z.string().optional(), MARKUP_PERCENT:z.coerce.number().min(0).max(50).default(7),
 LIVE_BOOKING_ENABLED:z.enum(["true","false"]).default("false"), FLIGHTS_ENABLED:z.enum(["true","false"]).default("true"),
 HOTELS_ENABLED:z.enum(["true","false"]).default("true"), ADVENTURES_ENABLED:z.enum(["true","false"]).default("false"),
 RESEND_API_KEY:z.string().optional(), EMAIL_FROM:z.string().optional(), ADMIN_EMAIL:z.string().email().optional(), ADMIN_ACCESS_HASH:z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(), ADMIN_TOTP_SECRET:z.string().regex(/^[A-Z2-7]{20,128}$/).optional()
});
export function config(){
 const settings=envSchema.parse(Object.fromEntries(Object.entries(process.env).filter(([,v])=>v!=="")));
 const sandbox=settings.NUITEE_API_KEY?.startsWith("sand_") ?? false;
 return {...settings,sandbox,bookingAllowed: sandbox || settings.LIVE_BOOKING_ENABLED==="true"};
}

