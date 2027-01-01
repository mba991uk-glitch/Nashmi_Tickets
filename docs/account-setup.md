# External setup checklist

## Administrative access
The administrative control center has independent two-factor access. Configure a random access credential and store only its SHA-256 digest in `ADMIN_ACCESS_HASH`. Generate a separate Base32 TOTP secret and enroll it in the owner's authenticator app; store it as server secret `ADMIN_TOTP_SECRET`. Never put either in GitHub or customer pages. No admin is enabled by default. TOTP replay is denied within the server validity window per account. The owner signs in with username owner (or blank). Owner-created employees have generated high-entropy credentials and TOTP enrollment keys shown once to the owner; deliver them through an appropriate secure channel. Accounts must be disabled when access should be revoked. Rotate all initial Sandbox credentials before production.

### Owner credential rotation
Apply `migrations/0012_admin_owner_access.sql` before deploying the rotation feature. Existing `ADMIN_ACCESS_HASH` and TOTP enrollment remain usable on first sign-in; existing owner cookies are invalidated once on upgrade. The owner can then use Admin → Security, verify the current credential and a new unused authenticator code, and set a new numeric credential of 4–200 digits, or a long credential of 20–200 characters (uppercase English letter, number and symbol required). The database stores a salted scrypt digest; the audit event contains no credentials. All previous owner sessions are revoked, while staff and customer sessions remain independent.

For break-glass recovery set `ADMIN_ACCESS_HASH` to the SHA-256 digest of a **fresh random** credential in Cloudflare (never restore an old hash). The database rotation is bound to the previous bootstrap fingerprint and becomes inactive when the bootstrap changes. Keep `ADMIN_TOTP_SECRET` unchanged unless re-enrolling MFA separately. Do not remove the bootstrap secret. Do not roll back to application versions predating this feature after the first rotation: older versions ignore the new DB credential. If an emergency rollback is necessary, first reset the bootstrap to a fresh credential. Database access errors fail closed.

## Scheduled cleanup
Apply `migrations/0013_maintenance_cleanup.sql` with the other migrations. The scheduled worker prunes expired rate-limit rows, one-time codes, expired auth sessions and webhook replay records; it needs `DELETE` on `rate_limits`, `otp_challenges` and `provider_webhook_events` and nothing else. `admin_audit` remains append-only.

## Administration migration
Apply migrations/0001_init.sql on a fresh database and migrations/0002_admin.sql as the database owner. For an existing installation apply only pending migrations. For the restricted Nashmi runtime role, grant SELECT, INSERT, UPDATE on site_settings and admin_staff; grant SELECT, INSERT (not UPDATE or DELETE) on admin_audit. No migration contains secrets. The site_settings singleton is the authoritative runtime configuration, with environment defaults until initialized. Services are constrained by provider/environment capability; disabling services stops new searches and prebooks, not settlement of existing payments. LIVE_BOOKING_ENABLED and credentials remain outside the administration UI. Staff role restrictions are server-side, with a 30-minute session and immediate revocation on disabling. Configuration saves use optimistic versioning and atomic audit insertion. Owner and operations may request provider cancellation only after viewing a quote and explicitly confirming; neither can manually assert confirmation or refund success.

Reports show confirmed sales per currency, and provider-reported commission and refund amounts when available. They do not assert net profit or bank settlement. Excel and CSV exports contain no contact details. Sender setup is still required for email retries. Legal copy and verified company information require owner/legal approval.

## Payment reconciliation
The customer booking status now refreshes pending bookings at intervals, and the admin dashboard allows a pending booking to be reconciled by reading its provider record. The original Book call carries the internal client reference; unknown provider outcomes are never retried as Book. Webhook signing needs account-side registration and a shared secret from provider support; it is not enabled. Automated scheduled jobs, final refund event reconciliation and audit retention must be completed before live sales.

## Payment script pinning
The provider payment script receives the payment client secret, so `src/components/payment-sdk.ts` pins its URL and SHA-384 digest and the browser refuses any other bytes. When the provider publishes a new build, update the `v` query value and the digest together, then re-run the checkout smoke test; a mismatch fails the payment step with `PAYMENT_UNAVAILABLE` rather than executing unverified code.

## Email
Use a verified Nashmi Tickets sender on Resend. The connected verified Dramajo domain is not used. Configure `RESEND_API_KEY`, `EMAIL_FROM` only after sender verification. Confirmations are triggered after provider confirmation, not payment redirection; email failures cannot duplicate payment or booking.

## Legal and live launch
Provide the business's verified name, registration/licence where applicable, physical address, legal contact and support email for both languages. Review privacy, consumer rights, terms, cancellation, merchant of record, settlement and tax obligations. No real sales before all acceptance criteria and production approvals.
