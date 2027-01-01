# External setup checklist

## Administrative access
The administrative control center has independent two-factor access. Configure a random access credential and store only its SHA-256 digest in `ADMIN_ACCESS_HASH`. Generate a separate Base32 TOTP secret and enroll it in the owner's authenticator app; store it as server secret `ADMIN_TOTP_SECRET`. Never put either in GitHub or customer pages. No admin is enabled by default. TOTP replay is denied within the server validity window per account. The owner signs in with username owner (or blank). Owner-created employees have generated high-entropy credentials and TOTP enrollment keys shown once to the owner; deliver them through an appropriate secure channel. Accounts must be disabled when access should be revoked. Rotate all initial Sandbox credentials before production.

## Administration migration
Apply migrations/0001_init.sql on a fresh database and migrations/0002_admin.sql as the database owner. For an existing installation apply only pending migrations. For the restricted Nashmi runtime role, grant SELECT, INSERT, UPDATE on site_settings and admin_staff; grant SELECT, INSERT (not UPDATE or DELETE) on admin_audit. No migration contains secrets. The site_settings singleton is the authoritative runtime configuration, with environment defaults until initialized. Services are constrained by provider/environment capability; disabling services stops new searches and prebooks, not settlement of existing payments. LIVE_BOOKING_ENABLED and credentials remain outside the administration UI. Staff role restrictions are server-side, with a 30-minute session and immediate revocation on disabling. Configuration saves use optimistic versioning and atomic audit insertion. Owner and operations may request provider cancellation only after viewing a quote and explicitly confirming; neither can manually assert confirmation or refund success.

Reports show confirmed sales per currency, and provider-reported commission and refund amounts when available. They do not assert net profit or bank settlement. Excel and CSV exports contain no contact details. Sender setup is still required for email retries. Legal copy and verified company information require owner/legal approval.

## Payment reconciliation
The customer booking status now refreshes pending bookings at intervals, and the admin dashboard allows a pending booking to be reconciled by reading its provider record. The original Book call carries the internal client reference; unknown provider outcomes are never retried as Book. Webhook signing needs account-side registration and a shared secret from provider support; it is not enabled. Automated scheduled jobs, final refund event reconciliation and audit retention must be completed before live sales.

## Email
Use a verified Nashmi Tickets sender on Resend. The connected verified Dramajo domain is not used. Configure `RESEND_API_KEY`, `EMAIL_FROM` only after sender verification. Confirmations are triggered after provider confirmation, not payment redirection; email failures cannot duplicate payment or booking.

## Legal and live launch
Provide the business's verified name, registration/licence where applicable, physical address, legal contact and support email for both languages. Review privacy, consumer rights, terms, cancellation, merchant of record, settlement and tax obligations. No real sales before all acceptance criteria and production approvals.
