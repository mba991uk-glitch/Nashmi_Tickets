# Search design, theme and daily calendar — Sandbox verification

Date: 2026-12-29 (Berlin time). Target: the existing isolated `nashmi-tickets-sandbox` Worker; no changes to domain/DNS, paid plans, secrets or production configuration.

## Delivered
- Public search card follows the owner's supplied two mobile screenshots: travel tabs, round trip default, two airport fields, swap, departure/return, traveller and cabin selectors, red search action, dark and light theme toggle.
- The global airport/country/city search is retained. The theme preference is separate from language and display currency.
- One date dialog shows departure/return tabs, month navigation, seven columns, real daily lowest total, selected dates and green lowest-price cells. No fixed bottom action. Dates without a quote are shown as a dash; no fabricated amounts.
- Calendar requests use the same ordinary rate search and server-side markup as the booking flow. Database snapshots are scoped to exact parameters, environment and markup, expire after 15 minutes, and do not contain personal information or offer tokens. A database claim prevents concurrent duplicate probes; owner and global quotas bound provider traffic.
- Month probing is explicitly enabled on Sandbox only. Commercial bulk price discovery requires separate entitlement/cost approval; the production calendar otherwise reads real cached ordinary searches. No premium matrix or price-index calls.

## Live verification
- Real 390 × 844 browser: dark/light, persistence after reload, Arabic RTL and English LTR; document width 390 in both (no horizontal page overflow).
- Calendar lookup for January 2027, AMM–IST round-trip, 7-night duration, one adult, economy: all 31 dates returned a real provider price. First load returned 24 prices and several 503 responses; reopening and loading the missing days recovered all seven. Database aggregate confirmed 31 PRICE rows and one distinct amount, USD 276.810. Equal prices are all legitimately marked cheapest. Price comes from Sandbox's actual response, not an invented varying series. 
- Selected a priced departure and its return date from the calendar; ordinary provider flight search returned 80 displayed offers.
- Currency changed to USD; the first result displayed USD 276.81. English toggle set LTR. Hotel search then returned 80 displayed offers.
- TypeScript check and 44 unit/integration tests passed. A concurrent local test run had a temporary PGlite setup timeout; a subsequent full run passed.
- Applied additive calendar table migration and verified restricted runtime role privileges. Build performed without local secrets and scanned for secret matches (zero).
- No new real payment, booking, cancellation, adventure, or email test was performed during this design-specific change. Existing provider permission restrictions remain.

The calendar display prices are indicative totals for the chosen party and stay length, not held rates. Exact offers are retrieved at search and verified before purchase.

**Follow-up:** The manual month loading button described above was removed at the owner's request. For the current automatic behavior and verification, see [automatic calendar test report](automatic-calendar-test-report.md).

**Current behavior:** The owner subsequently removed daily calendar prices to avoid per-date provider search expense. See [date-only verification](date-only-calendar-test-report.md).
