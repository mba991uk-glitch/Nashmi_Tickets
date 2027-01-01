# Nashmi Tickets — Sandbox development

من قلب الأردن… إلى العالم.

Arabic-first bilingual travel booking platform. The project is **not approved for live sales**. The protected review environment uses Sandbox only. Adventures remain disabled because the account does not have access. All prices are supplied by the travel API; no fabricated inventory.

## Run locally

Requirements: Node.js 24, npm, PostgreSQL (Neon compatible).

1. `npm ci`
2. Copy `.env.example` to `.env.local`; never commit it. Create a separate development database. Apply `migrations/0001_init.sql` and `migrations/0002_admin.sql` once as the database owner, create the restricted runtime role `nashmi_runtime` and grant only the required per-table privileges. Migration `0003_calendar.sql` is historical; the former calendar price cache is no longer used.
3. Set `DATABASE_URL` using the restricted role, `NUITEE_API_KEY` to your Sandbox key, and `SESSION_SECRET` and `PII_ENCRYPTION_KEY` to different 32-byte random hex strings generated with `openssl rand -hex 32`. Set `PREVIEW_ACCESS_CODE` to a unique long random code, `APP_URL=http://localhost:3000`.
4. `npm run dev` and open http://localhost:3000. Use the private access code.
5. Tests: `npm run typecheck`, `npm test`, `npm run build`. Browser tests: install a supported Chromium with `npx playwright install chromium`, then `npm run e2e`.

## Services and checkout

- Flight search: legs-based API, verify, passenger/contact validation, checkout session with the official payment SDK. Hotel search: catalog by city and country, live rates and room offers, checkout session with official SDK. The customer is shown the amount/currency charged before starting payment.
- Flight and hotel rates request the central markup at the provider. Returned retail prices already include provider-applied margin; do not multiply them again. The default 7% is for Sandbox evaluation, not approved for sales or guaranteed commission.
- USD is the checkout currency; JOD is the default display currency. The free daily USD reference exchange rates from ExchangeRate-API are indicative and converted on the fly. No fabricated FX. If rates fail, the verified charge currency is displayed. Actual payment amount is the provider's final price.
- The calendar is date-only: opening it, changing months or selecting dates makes no price or search requests. Prices appear in actual flight/hotel results after the visitor submits a search.
- Flight booking reference is distinct from ticket issuance; confirmation requires a provider-confirmed result. The SDK keeps card data out of the application server. A browser redirect is not proof of payment: the server independently verifies the existing Stripe intent against the expected amount and environment before completing Book with the stored transaction ID. An authorized unexpired hold can also be recovered by the scheduled worker. Expired or uncertain payment sessions require review. See [Phase 01](docs/phase-01-booking-payment-stability.md). An atomic database state claim prevents concurrent Book submissions. Unknown outcomes remain pending; do not retry an uncertain payment.
- Cancellation requires an explicit quote and confirmation. Hotel policy is evaluated from current provider details; unknown policies do not permit self-service cancellation. Refunds are pending until an authoritative settlement is available.
- Guest session bookings work without account signup. Email OTP and confirmations require `RESEND_API_KEY` and a verified `EMAIL_FROM` for Nashmi Tickets. Administrative access is disabled until separate access credentials and TOTP MFA are configured. The protected control center includes booking and customer records, payment/refund tracking, provider reconciliation and cancellation quotes, business settings, service/markup and currency control, content, CSV/XLSX export, role-restricted staff accounts and audit logs. See [account setup](docs/account-setup.md).
- No production credentials, domain changes, paid add-ons, actual customer data or real purchases.

## Cloudflare deployment (isolated review)

The checked-in `cloudflare.config.ts` and `vite.config.ts` target a dedicated Worker `nashmi-tickets-sandbox`. Build with `npm run build:vinext`. Use the Cloudflare secrets interface for the database connection, API key, session/encryption keys and preview access code. Set `APP_URL` to the exact HTTPS Worker URL, `LIVE_BOOKING_ENABLED=false`, and the service flags. Do not copy secrets into Vite configuration or build artifacts. Do not attach custom domains or enable paid services. This setup must be validated on the live Worker, not only built.

## Production switch

**Do not change the key to production alone while the site remains open for review.** Key prefix selects the SDK environment automatically; production booking is blocked unless `LIVE_BOOKING_ENABLED=true`. Before explicit owner acceptance: confirm production permissions and payout/margin, real currency settlement, service terms, privacy/legal identity, verified sender, payment acceptance, ticketing, cancellations/refunds, operational reconciliation and admin MFA. Set the production key and production database/secrets using server environment settings, not code. Keep the Sandbox inaccessible to real customers. Follow the checklist in [the plan](docs/implementation-plan.md).

Official references: https://docs.nuitee.com/docs/search-flights-rates · https://docs.nuitee.com/docs/build-a-flight-booking-experience · https://docs.nuitee.com/docs/user-payment · https://docs.nuitee.com/docs/direct-stripe-integration-stripe-elements · https://docs.nuitee.com/docs/canceling-a-booking · https://docs.nuitee.com/docs/flight-cancellations-refunds

## Current limitations

This is a functional development baseline rather than a certified production system. Adventures are blocked by provider permissions. Hotel discovery is limited to returned catalog/rate pages. Automated reconciliation/webhooks, admin credential enrollment, legal approval, verified email and fully verified end-to-end payment are not complete. The test report identifies actual results separately from unit tests. Do not present pending or untested work as complete.

### تقويم التواريخ والمظهر | Date calendar and themes

- Theme defaults to dark and the visitor's light/dark choice is stored locally. Arabic and English remain independent of the theme.
- The date-only calendar keeps departure/return and check-in/check-out, selected ranges, trip duration, month navigation, and the original responsive design.
- All daily calendar price endpoints, automatic searches and price-cache writes have been removed at the owner's request. The historical database table is left intact; no destructive database migration is needed. Actual flight and hotel results, pricing and checkout are unchanged.

### Automatic database migrations on main

Cloudflare Workers Builds builds `main` with `env -u MIGRATION_DATABASE_URL npm run build:vinext` and runs `npm run db:migrate && env -u MIGRATION_DATABASE_URL npx cf deploy --prebuilt --force` as its deploy command. The first command uses the **build-only secret** `MIGRATION_DATABASE_URL` (direct Neon database owner connection, never a Worker runtime binding or a committed value). The application keeps its restricted `DATABASE_URL`.

The existing database was baselined through 0013 after checking its schema and permissions. The private `nashmi_deploy.migrations` ledger records the filename and SHA-256 of every migration. The runner locks and applies only new files, in one transaction, and stops deployment on any SQL error, checksum mismatch, missing ledger, or stale revision. Previously applied migration files must never be edited or removed. New migrations use the next four-digit number; do not include transaction-control or nontransactional SQL. Keep migrations compatible with the currently running Worker because Postgres commits before the new Worker is deployed. If deployment fails after the database commit, retry deployment; the migration will not run twice. Initialize a different database's ledger only after verifying its schema and migration history, with its own owner credential.
