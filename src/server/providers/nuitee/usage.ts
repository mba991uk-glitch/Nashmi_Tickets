import {sql} from "drizzle-orm";
import {db} from "@/database/db";
export function providerOperation(path:string,method:string){
 const p=path.split("?")[0];
 if(p==="/flights/rates")return "flight_search";
 if(p==="/hotels/rates")return "hotel_search";
 if(p==="/flights/verify")return "flight_verify";
 if(p==="/flights/prebooks"||p==="/rates/prebook")return "prebook";
 if(/^\/flights\/prebooks\/[^/]+\/services$/.test(p))return "flight_extras";
 if(/^\/(flights\/)?prebooks\/[^/]+$/.test(p))return "prebook_read";
 if(p==="/rates/book"||p==="/flights/bookings"&&method==="POST")return "booking_submit";
 if(/^\/flights\/bookings\/[^/]+\/cancellations$/.test(p))return method==="GET"?"flight_cancel_quote":"flight_cancel";
 if(/^\/(flights\/)?bookings\/[^/]+$/.test(p))return method==="PUT"?"hotel_cancel":"booking_read";
 if(p==="/flights/bookings"||p==="/bookings")return "booking_list";
 if(p==="/commissions/report")return "commission_report";
 if(p==="/data/hotels"||p==="/data/hotel")return "hotel_content";
 if(p==="/data/flights/airports"||p==="/data/cities"||p==="/data/countries")return "destination";
 return "other";
}
export async function trackUsage(operation:string,status:number|null,duration:number){
 // Best effort, never change booking or payment response due to telemetry.
 try{await db().execute(sql`INSERT INTO provider_usage_daily(day,operation,requests,failures,transport_failures,rate_limited,latency_ms,last_status,last_at)
 VALUES ((now() AT TIME ZONE 'UTC')::date,${operation},1,${status===null||status>=400?1:0},${status===null?1:0},${status===429?1:0},${Math.max(0,Math.min(180000,Math.round(duration)))},${status},now())
 ON CONFLICT(day,operation) DO UPDATE SET requests=provider_usage_daily.requests+1,failures=provider_usage_daily.failures+excluded.failures,transport_failures=provider_usage_daily.transport_failures+excluded.transport_failures,rate_limited=provider_usage_daily.rate_limited+excluded.rate_limited,latency_ms=provider_usage_daily.latency_ms+excluded.latency_ms,last_status=excluded.last_status,last_at=excluded.last_at`)}catch{/* usage monitoring is never a financial operation */}
}
