# Phase 06 — My bookings and customer service

Base: Phase 04 main (576f3da355d792b41b22d1159333b07bca86bea2). Phase 05 was still an independent unmerged branch at implementation time; this branch does not contain its changes.

## Scope
- Customer booking categories: all, upcoming, past, pending and cancelled. A flight is not treated as a completed upcoming/past trip until payment and issuance are confirmed. Existing cancellation, payment recovery, provider updates and hotel invoice actions remain unchanged.
- Per-booking management: current recorded itinerary, included and added baggage/seats, hotel dates/address/board, ticket issuance status, traveller/guest names (only verified email; never passport or payment details). Existing flight receipt notification and official hotel invoice actions remain in their current workflows. Flight PDF construction belongs to Phase 07.
- Service request types depend on booking kind and current status. Post-ticket seat/baggage requests are manual review only, not purchase or provider API mutation. Requests do not themselves authorize changing names, flights, hotels, cancelling or charging/refunding.
- New requests use a customer-generated idempotency ID, an active-per-category database uniqueness constraint, exact current booking email authorization on both read and INSERT SELECT, bounded inputs, per-email throttling and encrypted message/history. Temporary guest checkout authorization does not grant service-centre access. Names are projected explicitly and only shown after verified email. Customer sees up to 50 most relevant requests per booking (open first).
- Admin operations/owner only: filter request queue by status, open linked booking, update New → In progress → Awaiting provider or Completed with a customer-visible note. Responses and actor history are encrypted; stale revisions reject, completed requests are immutable, admin reads/updates audited. Status is a support workflow, not a financial or booking-state transition.
- Additive migration 0009 creates one table, constraints and indices and grants SELECT/INSERT/UPDATE to existing nashmi_runtime (no DELETE). No existing bookings modified. Apply migration using DB owner before enabling new code in production. No migration to actual Neon, deployment, provider transaction or new email workflow performed by this branch.

## Verification
Tests cover customer account and OTP isolation, guest active booking denial, request deduplication including concurrency, permissions, encrypted personal data and replies, permitted state transitions, stale revisions, admin/viewer separation, no provider calls or changes to payment/booking state, and grouping and category logic. Production and actual provider sandbox are separate acceptance checks.
