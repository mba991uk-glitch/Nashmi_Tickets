# Date-only calendar — owner-approved removal of daily pricing

2026-12-29. The owner explicitly requested removing all daily calendar pricing because individual date searches can incur costs. Date selection remains local and does not request prices under any mode or environment.

- Removed the automatic calendar loader, price UI/status/errors, both calendar price API routes, provider minimum-price helper, and calendar-cache writes from ordinary search. The formerly used database migration/table remain as historical data; no destructive database change.
- Kept the responsive dark/light date picker, Monday-first month grid, navigation, departure/return and check-in/check-out, selected date range, and number of nights. Date arithmetic is pure local code.
- TypeScript check, build, and all 44 unit/integration tests passed.
- Real 390×844 browser on the deployed Sandbox Worker: opened the flight calendar, moved forward three months and backward three months, selected departure/return (January 13–20, seven nights), and observed **zero** search/calendar endpoint requests before pressing Search.
- Explicit flight search issued one /api/search request and returned 80 displayed offers. Hotel date navigation made no extra search requests; explicit hotel search issued one additional /api/search request and returned 80 displayed offers.
- Verified both retired endpoints return HTTP 404. Thus old page versions cannot use those endpoints to run the daily search feature.
- No changes to the custom domain, secret bindings, production settings, payment flow or paid services. No additional booking/payment transaction tested in this date-only correction.
