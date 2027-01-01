# Phase 01 — Booking and payment stability
Base: d0c6fea5584165d0d1859788b6125587e54dccb8. No DB migration, no deployment, no production or paid purchase.

## Contract
- Official Stripe PaymentIntent read (GET /v1/payment_intents/{id}, publishable key and original client secret): https://docs.stripe.com/api/payment_intents/retrieve
- Flight prebook provides a publishable key when applicable: https://docs.nuitee.com/reference/post_flights-prebooks
- Hotel direct Stripe keys are account-specific: https://docs.nuitee.com/docs/direct-stripe-integration-stripe-elements
- Hotel Book can take up to 2 minutes and a timeout is not a supplier rejection: https://docs.nuitee.com/docs/hotel-integration-guide

## Flow
Before opening the existing Payment SDK, verify the original intent is for the expected USD charge and environment and is eligible for payment. Verify again independently after return or scheduled recovery. Neither a redirect nor the absence of a booking proves a payment outcome. A verified authorization alone is not a ticket or captured payment. One conditional database claim permits exactly one local Book submission for that particular checkout; ambiguous results are reconciled via GET only. Do not retry financial POSTs. Cron prioritizes active checkouts every two minutes; expired/mismatched attempts become PAYMENT_REVIEW. Review keeps the encrypted secret for read-only inspection until a terminal cancellation or provider booking is established. No new intent is created during recovery. Customer can retry payment only against the existing eligible intent. The UI/admin show unresolved payment review and prohibit restarting that attempt.
The existing provider booking and payment confirmation remain the authoritative source of final status, not the Stripe authorization itself.

## Required before deployment
Verify actual Sandbox prebook/attach-services payloads and Stripe GET access for *both* flights and hotels. If the provider does not return publishableKey, configure NUITEE_STRIPE_PUBLISHABLE_KEY with the account's corresponding Sandbox or live Stripe publishable key from Nuitée Developer Tools (not the Stripe secret key, and not a Nashmi-owned Stripe account). Key/environment mismatches or unavailable verification fail closed before opening the payment widget. Current verification intentionally supports USD checkout only, consistent with the existing app. No client secret, API keys, or payment intent payloads should be logged; check the deployed platform's trace/log configuration for URL query redaction before enabling this flow.

Perform a Sandbox checkout with an authorized lost return, card rejection, timeout after Book, double-click/concurrent requests, expired session, and hotel/flight confirmation. Verify status against provider dashboard. No paid bookings. No production enablement.

## Scope limits
No proof of provider access or actual refund/hold release from unit tests. No guarantee of recovery if the inventory hold expires or the upstream APIs are unavailable. A failed submitted Book is not blindly repeated; unresolved money is escalated for provider review. The CAS guarantee is per checkout, not a global detection of a customer's separate searches/intentional independent bookings. Financial ledger and settlement rules remain Phase 02.

In the hotel Sandbox, if the matching prebook read also omits its publishable key and no key is configured, the server can resolve the public test key using the same fixed configuration endpoint as the pinned Payment SDK. Only the public `sandbox` selector is sent; Stripe intent ID, environment, amount and currency checks remain mandatory. Live mode still requires a provider-issued or configured publishable key.
