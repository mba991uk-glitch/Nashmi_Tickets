# Phase 02 — Cancellation, refund and financial reconciliation

Base: c3da53064611dd3a11a1b44347d2a0eda88e4725 (Phase 01). No new migration or provider financial write beyond the existing explicitly confirmed cancellation flow.

## Provider contract
- https://docs.nuitee.com/docs/flight-cancellations-refunds — selling-side cancellation/refund figures and undocumented agency settlement rules.
- https://docs.nuitee.com/reference/post_flights-bookings-bookingid-cancellations — cancellation result is an amount refunded **or to be refunded**; destination is significant.
- https://docs.nuitee.com/docs/canceling-a-booking — hotel cancellation policy.

The booking total, captured payment reported by the provider, cancellation entitlement, fee, reported transfer and destination are distinct. Do not infer baggage, margin or agency remittance from an unexplained difference. No second refund or card debit is introduced. A partial reported transfer remains under review rather than being represented as a verified full transfer. Invalid money, wrong currency, mismatched booking IDs or multiple records are not accepted as authoritative. Provider-initiated cancellation events require a matching GET with final cancelled status; never send a second cancellation. Existing cancellation consent and atomic claim continue to protect the initial financial request.

The admin report groups by original booking currency and booking creation date; entitlement, verified provider issuance, pending and review totals are separate. Unknown amounts are counted separately. Unverified legacy issued flags are not included in the verified report. These are operational amounts, not bank settlement or profit; do not sum across currencies. The admin detail shows up to 50 distinct recent financial observations in the existing cancellation JSON, committed together with status. There is no retroactive or invented history. The history is not a permanent accounting ledger; no separate bank or agency payout feed is available. It is not exposed through the public booking endpoint.

## Before merging
Test real Sandbox flight and hotel cancellations, a changed quote, zero and partial entitlement, delayed transfer or missing supplier fields, notification delivery, and admin reports against documented provider evidence. No live purchase or refund. No database migration or production activation. Explicit owner confirmation is necessary before merging.
