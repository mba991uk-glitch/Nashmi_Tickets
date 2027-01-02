import {sql} from "drizzle-orm";
import type {CancellationDetails} from "@/server/booking/cancellation-model";
import {pgTable,boolean,text,uuid,timestamp,integer,jsonb,numeric,uniqueIndex,index,primaryKey} from "drizzle-orm/pg-core";
export const bookings=pgTable("bookings",{
 id:uuid("id").primaryKey(),owner:text("owner").notNull(),emailHash:text("email_hash").notNull(),offerKey:text("offer_key").notNull(),
 kind:text("kind").notNull(),status:text("status").notNull(),paymentStatus:text("payment_status").notNull().default("NONE"),
 ticketStatus:text("ticket_status").notNull().default("NOT_ISSUED"),price:numeric("price",{precision:15,scale:3}).notNull(),currency:text("currency").notNull(),
 markup:numeric("markup",{precision:5,scale:2}).notNull(),summary:jsonb("summary").notNull(),encryptedDetails:text("encrypted_details"),
 prebookId:text("prebook_id").unique(),transactionId:text("transaction_id").unique(),paymentSecret:text("payment_secret"),providerId:text("provider_id").unique(),reference:text("reference"),refund:numeric("refund",{precision:15,scale:3}),refundCurrency:text("refund_currency"),
 cancellationDetails:jsonb("cancellation_details").$type<CancellationDetails>(),cancellationCheckAt:timestamp("cancellation_check_at",{withTimezone:true}),
 expiresAt:timestamp("expires_at",{withTimezone:true}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
},t=>[uniqueIndex("booking_offer_owner").on(t.owner,t.offerKey),index("booking_email").on(t.emailHash)]);
export const customerHiddenBookings=pgTable("customer_hidden_bookings",{
 bookingId:uuid("booking_id").notNull().references(()=>bookings.id),emailHash:text("email_hash").notNull(),hiddenAt:timestamp("hidden_at",{withTimezone:true}).defaultNow().notNull()
},t=>[primaryKey({columns:[t.bookingId,t.emailHash]})]);
export const bookingEvents=pgTable("booking_events",{id:uuid("id").primaryKey(),bookingId:uuid("booking_id").notNull().references(()=>bookings.id),status:text("status").notNull(),paymentStatus:text("payment_status").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()});
export const otpChallenges=pgTable("otp_challenges",{emailHash:text("email_hash").primaryKey(),codeHash:text("code_hash").notNull(),attempts:integer("attempts").notNull().default(0),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),sentAt:timestamp("sent_at",{withTimezone:true}).defaultNow().notNull()});
export const rateLimits=pgTable("rate_limits",{key:text("key").primaryKey(),count:integer("count").notNull(),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull()});
export const emailEvents=pgTable("email_events",{key:text("key").primaryKey(),bookingId:uuid("booking_id").references(()=>bookings.id),status:text("status").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),encryptedPayload:text("encrypted_payload"),attemptCount:integer("attempt_count").notNull().default(0),nextAttemptAt:timestamp("next_attempt_at",{withTimezone:true}),firstAttemptAt:timestamp("first_attempt_at",{withTimezone:true}),leaseToken:text("lease_token"),providerMessageId:text("provider_message_id"),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()});
export const cancellationQuotes=pgTable("cancellation_quotes",{bookingId:uuid("booking_id").primaryKey().references(()=>bookings.id),quote:jsonb("quote").notNull(),token:text("token").notNull(),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull()});
export const siteSettings=pgTable("site_settings",{id:text("id").primaryKey(),value:jsonb("value").notNull(),version:integer("version").notNull().default(1),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()});
export const adminOwnerAccess=pgTable("admin_owner_access",{id:text("id").primaryKey(),bootstrapFingerprint:text("bootstrap_fingerprint").notNull(),accessHash:text("access_hash").notNull(),revision:uuid("revision").notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()});
export const adminStaff=pgTable("admin_staff",{id:uuid("id").primaryKey(),username:text("username").unique().notNull(),displayName:text("display_name").notNull(),role:text("role").notNull(),accessHash:text("access_hash").notNull(),encryptedTotp:text("encrypted_totp").notNull(),enabled:boolean("enabled").notNull().default(true),version:integer("version").notNull().default(1),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()});
export const adminAudit=pgTable("admin_audit",{id:uuid("id").primaryKey(),actor:text("actor").notNull(),action:text("action").notNull(),target:text("target").notNull(),detail:jsonb("detail").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()});


export const providerWebhookEvents=pgTable("provider_webhook_events",{id:text("id").primaryKey(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()});

export const customerAccounts=pgTable("customer_accounts",{id:uuid("id").primaryKey(),emailHash:text("email_hash").notNull().unique(),encryptedEmail:text("encrypted_email").notNull(),passwordHash:text("password_hash").notNull(),authVersion:integer("auth_version").notNull().default(1),resetTokenHash:text("reset_token_hash").unique(),resetExpiresAt:timestamp("reset_expires_at",{withTimezone:true}),encryptedProfile:text("encrypted_profile"),pendingEmailEncrypted:text("pending_email_encrypted"),emailChangeCodeHash:text("email_change_code_hash"),emailChangeExpiresAt:timestamp("email_change_expires_at",{withTimezone:true}),emailChangeTokenHash:text("email_change_token_hash").unique(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()});
export const customerAuthSessions=pgTable("customer_auth_sessions",{tokenHash:text("token_hash").primaryKey(),emailHash:text("email_hash").notNull(),accountId:uuid("account_id").references(()=>customerAccounts.id,{onDelete:"cascade"}),authVersion:integer("auth_version"),ownerHash:text("owner_hash").notNull(),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()},t=>[index("customer_auth_sessions_email_idx").on(t.emailHash),index("customer_auth_sessions_expiry_idx").on(t.expiresAt)]);
export const customerSignupChallenges=pgTable("customer_signup_challenges",{emailHash:text("email_hash").primaryKey(),codeHash:text("code_hash"),encryptedEmail:text("encrypted_email"),passwordHash:text("password_hash"),tokenHash:text("token_hash").unique(),attempts:integer("attempts").notNull().default(0),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),sentAt:timestamp("sent_at",{withTimezone:true}).defaultNow().notNull()});
export const customerAuthEvents=pgTable("customer_auth_events",{id:uuid("id").primaryKey(),emailHash:text("email_hash"),event:text("event").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()},t=>[index("customer_auth_events_created_idx").on(t.createdAt)]);

export const bookingServiceRequests=pgTable("booking_service_requests",{
 id:uuid("id").primaryKey(),bookingId:uuid("booking_id").notNull().references(()=>bookings.id),
 category:text("category").notNull(),status:text("status").notNull().default("NEW"),
 encryptedMessage:text("encrypted_message").notNull(),encryptedHistory:text("encrypted_history").notNull(),
 unread:boolean("unread").notNull().default(true),encryptedWorkflow:text("encrypted_workflow"),
 version:integer("version").notNull().default(1),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
},t=>[index("booking_service_requests_booking_idx").on(t.bookingId,t.createdAt),index("booking_service_requests_queue_idx").on(t.status,t.updatedAt),index("booking_service_requests_box_idx").on(t.status,t.unread,t.updatedAt),uniqueIndex("booking_service_requests_active_idx").on(t.bookingId,t.category).where(sql`${t.status} NOT IN ('CLOSED','REJECTED')`)]);
export const serviceRequestEvents=pgTable("service_request_events",{
 id:uuid("id").primaryKey(),requestId:uuid("request_id").notNull().references(()=>bookingServiceRequests.id),
 kind:text("kind").notNull(),dedupeKey:text("dedupe_key").notNull().unique(),unread:boolean("unread").notNull().default(true),
 encryptedPayload:text("encrypted_payload").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
},t=>[index("service_request_events_box_idx").on(t.kind,t.unread,t.createdAt)]);

export const bookingDocumentJobs=pgTable("booking_document_jobs",{key:text("key").primaryKey(),bookingId:uuid("booking_id").notNull().references(()=>bookings.id),kind:text("kind").notNull(),status:text("status").notNull().default("WAITING"),attempts:integer("attempts").notNull().default(0),nextAttemptAt:timestamp("next_attempt_at",{withTimezone:true}).notNull().defaultNow(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow()});
export const supportTickets=pgTable("support_tickets",{
 id:uuid("id").primaryKey(),mailbox:text("mailbox").notNull(),senderHash:text("sender_hash").notNull(),encryptedContact:text("encrypted_contact").notNull(),status:text("status").notNull().default("OPEN"),unread:boolean("unread").notNull().default(false),inboundVersion:integer("inbound_version").notNull().default(0),serviceRequestId:uuid("service_request_id").references(()=>bookingServiceRequests.id),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
});
export const supportMessages=pgTable("support_messages",{
 id:uuid("id").primaryKey(),ticketId:uuid("ticket_id").notNull().references(()=>supportTickets.id),direction:text("direction").notNull(),inboundId:text("inbound_id").unique(),messageHash:text("message_hash"),encryptedPayload:text("encrypted_payload").notNull(),status:text("status").notNull(),providerMessageId:text("provider_message_id"),leaseToken:text("lease_token"),firstAttemptAt:timestamp("first_attempt_at",{withTimezone:true}),nextAttemptAt:timestamp("next_attempt_at",{withTimezone:true}),attemptCount:integer("attempt_count").notNull().default(0),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const supportSyncState=pgTable("support_sync_state",{id:text("id").primaryKey(),cursor:text("cursor"),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()});
