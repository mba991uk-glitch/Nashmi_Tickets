# Automatic monthly calendar correction — 2026-12-29

The owner requested removing the manual monthly-price button and loading prices automatically. This change replaces that button with a small loading status only while real requests are running. Opening the calendar or changing its month automatically retrieves the cached quotes and requests missing dates through the existing ordinary Sandbox rate-search endpoints.

- Cache hits render without new provider calls; selection/date context is preserved. The selected date is prioritized, with no more than two queued daily requests at a time.
- Closing the calendar, changing month/route or leaving the view aborts the old client queue. In-flight server claims remain protected by the existing cache and expiry policy.
- Existing global Sandbox limit remains 60 provider probes per day; per-session allowance is now 60/hour (formerly 35/hour, without raising the global budget). No paid price-index endpoints or commercial services enabled. Live-production bulk discovery remains disabled pending owner approval of entitlement/cost.
- TypeScript check, build, and all 51 unit/integration tests passed, including automatic missing-date requests, cached months, cancellation, quota handling, transient error retry and shared claim reuse.
- Live Worker tested in a 390×844 browser. Opening the calendar showed zero manual load buttons. Navigating to December 2026 automatically requested December 29, 30 and 31; each returned HTTP 200 / PRICE and all three rendered under their dates.
- Navigating forward displayed existing January prices and automatically issued missing-date requests; February similarly displayed available prices and initiated February 3/4 requests without any manual action. Closing the dialog stopped further queued requests (the browser test observed no new request after closing). Full-month price availability was not re-tested across every month; actual individual availability remains subject to provider responses and the existing safety budget.
- Published to the isolated Sandbox Worker, with no domain, credential, payment, paid-plan or production changes.

**Superseded by owner decision:** Daily calendar prices were removed completely. See [date-only verification](date-only-calendar-test-report.md).
