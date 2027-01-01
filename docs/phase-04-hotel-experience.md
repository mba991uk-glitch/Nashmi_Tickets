# Phase 04 — Hotel discovery and experience

Base: merged Phase 03 on main (ea02b1ff30670430e78bc15a140f5d7916a9ea38).

## Scope

- Search by city/country and optional hotel name. Guest nationality is explicit. Retrieve 30 properties per requested batch (up to 10 batches), request current availability, preserve at least one valid offer per available property and offer alternatives up to 120 offers. No background searches or paid Places/geolocation service. Filters and sorting apply to the currently loaded batch, not all worldwide inventory.
- Shared occupancy allocation across search and checkout; adults distributed evenly across rooms; children assigned to a selected room. Validate rate occupancy and preserve exact provider offer identity.
- Request Room Mapping and use exact mappedRoomId joins inside matching property data; read content only for the selected offer. Where no mapped offers are returned for properties, perform at most one ordinary rates request for those IDs. Room coverage, photos and description depend on the provider; never substitute unrelated rooms. Static property details, amenities, check-in/out times, useful facts and map link only when verified coordinates exist.
- Filters: total price, refundable rates, minimum stars/guest rating, available property amenities, meal plan, sort by price/rating. Guest and room-specific data are bilingual in the existing responsive identity; provider-supplied names remain original.
- Keep hotel prebook as authoritative price/availability recheck. Display per-room rate names, meal plans, total stay, average nightly cost for all rooms, included taxes, additional fees and unknown inclusion separately; show changed quote and require UI acknowledgement before opening payment. Existing payment and cancellation safeguards remain in place.
- Official invoice: authenticated GET /api/hotel-invoice?id=<local booking id>, authorized by existing booking ownership scope, confirmed/paid hotels only; server fetches PDF using the provider booking ID and the API key from environment. The provider service accepts that key only as a `key` query parameter (a header variant answers `Project not found`), so the URL is never logged, redirects fail closed and the response is never cached; requesting header authentication from the provider is the only way to remove the residual exposure in their access logs. Validate MIME, PDF magic and 10 MiB size, no redirects, no public caching or secret leakage. Download from booking status or My Bookings; report unavailability rather than fabricate an invoice. No automatic invoice email attachment.
- No database migration or changes to Cloudflare, Nuitée account settings, live payment activation, or existing bookings. No paid operations. No true provider fulfillment claimed from local tests.

## Official documentation

- https://docs.nuitee.com/reference/get_data-hotels
- https://docs.nuitee.com/reference/post_hotels-rates
- https://docs.nuitee.com/docs/room-details
- https://docs.nuitee.com/docs/displaying-hotel-details
- https://docs.nuitee.com/docs/hotel-rates-api-json-data-structure
- https://docs.nuitee.com/docs/user-payment
- https://docs.nuitee.com/reference/api-errors-for-hotel-booking-workflow

## Verification required after review

Actual Sandbox provider content, availability and invoice delivery still need a real authorized sandbox booking/read on the deployed version. Verify multi-room pricing and policies with Nuitée, and guest invoice without exposing credentials. Local mocked responses and isolated DB tests are not proof of provider access or production payment readiness.
