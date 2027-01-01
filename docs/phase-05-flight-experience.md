# Phase 05 — Flight experience

Base: Phase 04 on main (576f3da355d792b41b22d1159333b07bca86bea2).

- Preserve marketing and actual operating carrier/flight, airport names, technical stops, fare family, segment cabin/fare and baggage scope when supplied. Explicit unknown values remain unknown; no invented allowance or policy.
- Compare distinct fares on identical itineraries even when baggage is identical; exact supplier offer token remains attached to each choice. Airline and total-duration filters use the loaded offer data; existing price/fastest/direct/refundable filters and calendar remain.
- Exclude already expired and malformed flight offers, display provider expiry where present, and verify updated segments, fare terms/baggage and price on selection and again immediately before prebook. Reverification detects changed itinerary/fare even when price is unchanged.
- Confirmed provider itinerary updates carry operating carrier and technical stops, retaining original financial data. Existing stage 01–03 checkout and webhook controls remain.
- Multi-city is documented using ordered legs but account-specific availability and unambiguous per-leg mapping have not been verified; no multi-city control is enabled. Post-ticket seat/baggage purchases are not enabled without the provider's account-specific activation and separate financial workflow.
- No database migration, deployment, paid transaction or new provider permission is required for these code changes.

References:
- https://docs.nuitee.com/reference/post_flights-rates
- https://docs.nuitee.com/reference/post_flights-verify
- https://docs.nuitee.com/docs/build-a-flight-booking-experience

Verification: local unit/integration tests include malformed and expired offers, operating carrier, fare/terms/baggage normalization, same-itinerary alternatives, technical stops, and verified itinerary completeness. A browser spec covers new airline and duration filters; it must run on an environment with working Chromium. Sandbox end-to-end booking and provider capability verification remain acceptance prerequisites, not proven by mocked tests.
