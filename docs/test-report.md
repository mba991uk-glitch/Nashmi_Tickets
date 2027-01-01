# Nashmi Tickets — Sandbox verification report

Date: 2026-12-28. This is a technical acceptance checkpoint, not production approval.

## Verified
- Next.js type checking and production build succeeded. Vinext/Cloudflare build succeeded. 24/24 automated tests passed (including price, validation, currency, encryption, TOTP, booking state and database idempotency).
- Independent Cloudflare Worker deployed at https://nashmi-tickets-sandbox.dramajo33.workers.dev/; access gate authenticated (HTTP 200). Existing server secrets retained, no custom domain changed or paid service enabled.
- After the portable encryption fix, remote browser API checks returned 80 real Sandbox flight offers (AMM–IST, 2027-02-15), 80 real hotel offers (Istanbul, 2027-02-15 to 2027-02-17), and 15 currency entries (HTTP 200).
- Local mobile browser: Arabic RTL, English LTR, EUR selection, genuine flight search, traveler details, prebooking, official embedded test-card payment, booking and later provider confirmation (CONFIRMED, payment completed, ticketed). The application reconciliation endpoint returned the confirmed airline reference. This was Sandbox, not a real charge.
- Local restricted database persisted the flight booking. Admin dashboard rejected an unauthenticated request and accepted a valid MFA session. Flight cancellation quote returned successfully; actual flight cancellation was not completed in the website.
- Earlier provider-only hotel Sandbox booking/refund verified using the provider test method; this is not evidence that the full embedded hotel checkout works on the website.

## Not verified or blocked
- Complete end-to-end remote flight booking and hotel embedded payment, actual website cancellation/refund, provider webhooks and scheduled reconciliation, and PWA installation need acceptance testing.
- Adventures provider endpoint returned HTTP 403. Adventures cannot be enabled before provider authorization; no fake offers are generated.
- Confirmation email sending requires authorized Nashmi sender/domain setup; no verified Nashmi sender was available. Remote admin enrollment remains pending.
- Calendar displays only dates for which real prices have been obtained; full live calendar coverage depends on provider capability. Display currency is converted; verified provider checkout used USD. Legal pages are drafts requiring owner/legal review.
- Production keys, production bookings, custom domain changes and production release were not performed. Sandbox does not guarantee production capability.
