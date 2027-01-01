# Administration control center — Sandbox verification

2026-12-29. Implemented the separate RTL/LTR administration workspace on the existing Sandbox Worker; no custom domain, production credentials or paid services changed.

## Implemented
- Responsive sidebar, live booking KPIs, 7-day activity, payment totals by original currency, mobile booking cards and detail timeline.
- Search, service/status/payment filters and pagination; customer contacts restricted to authorized roles; provider reconciliation and quoted, explicitly confirmed cancellations; reported refund tracking, not bank settlement.
- Central persistent configuration for markup, services, allowed/display currencies, default language/currency, bilingual public pages, suggested airports and company contact. Capability restrictions prevent adventures activation. Existing bookings and payments can still be reconciled/settled after a service stops new sales.
- Owner-created staff via independent high-entropy credentials and TOTP, scoped server-side permissions, revocation, append-only audit records for administrative actions. Existing owner MFA remains unchanged.
- CSV and XLSX reporting. Reported commissions distinguished from net profit; no personal detail or provider/payment secrets in exports.
- Email delivery status and idempotent retry for confirmed bookings. Verified sender, editable email templates, further system error monitoring, automated refund settlement and webhooks remain follow-up work.

## Verified
- Typecheck and Cloudflare production bundle succeeded; 31/31 isolated automated tests passed (including RBAC, migration constraints, atomic settings/audit and XLSX literal-cell checks). No secret values in built source scan.
- Non-destructive 0002 migration applied to the separate Sandbox database. Runtime role has SELECT/INSERT/UPDATE on configuration and staff, SELECT/INSERT only on audit.
- Live HTTPS API: preview login 200; unauthenticated admin dashboard 403; owner MFA 200; dashboard, bookings, customers, payments, financial report, settings, email, staff, audit, export and public settings 200. Actual existing booking details contained none of the checked secret fields.
- Changed default currency to USD, verified public settings reflected it, stale version rejected with 409, restored JOD. Changed central markup 7% to 7.01%, read it back, restored 7%.
- Created restricted QA viewer with independent TOTP, signed in successfully; booking list 200 and settings, customers, finance, staff and audit denied 403. Disabled QA account; existing session immediately rejected 403. Disabled QA record remains for audit.
- Actual Chromium on deployed URL: owner MFA 200; Arabic mobile 390px overview and booking cards had document width 390px, desktop 1440px matched document width and sidebar. Editable markup field read 7%. Visually checked both screenshots.
- Real Sandbox AMM–IST flight and Istanbul hotel searches after admin update each returned 80 offers (HTTP 200).
- Cancellation quote/submit controls call the provider flow, but this update did not cancel an existing reservation or test refund settlement. No real money/card transaction performed. Email remains blocked pending verified sender. Adventure remains unavailable. Net profit cannot be calculated from gross sales alone.
