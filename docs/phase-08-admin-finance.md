# Phase 08 — Admin finance and operations centre

## Deployment and evidence
Apply migrations/0011_finance_operations.sql with the migration owner **before** deploying this code. It adds two tables and an index, and preserves existing booking/payment/customer rows. Runtime finance records are append-only (select/insert), while metering is an aggregate upsert. If rolling application code back, leave the additive schema and finance history intact. No historical estimates are backfilled.

Finance and owner roles can view/export financial data and record new settlement revisions with an external evidence reference, explicit amount/currency and an audit event. Amounts left unknown stay null. Duplicate/stale revisions fail. Completion requires documented due/paid equality, documented costs, and resolved booking/payment state. Reference numbers should not contain card, passenger or other sensitive information. The record is operator-attested evidence, not an independent bank confirmation.

All reports group by original currency and use booking creation dates in UTC. Gross sales can include previously confirmed subsequently cancelled bookings. Quoted commission is not earned or transferred commission. Capture is reported only when known, in the same currency. Net is limited to resolved bookings with complete documented costs and commission settlement; it is not overall company net profit. The cancellation report requires the provider's recorded refund amount/currency, matching transfer and issuance evidence. Do not mix provider account reporting with booking settlement or infer fees.

Service margin overrides are optional and preserve the existing global fallback; flight ancillary overrides are only requested if set. The provider may ignore overrides without account permission. Experiences remain disabled. No price is invented, converted into a charge currency, or increased locally a second time.

Operations counts and issue queue use local booking/service/email/document data. API usage measures HTTP attempts/failures and transport errors since activation; it is not a provider bill or a complete external status log. No raw path, API token, booking reference, request body or passenger data is saved in usage aggregates.

The provider commission API uses the documented endpoint and sandbox selector: https://docs.nuitee.com/ and https://da.liteapi.travel/commissions/report. The parser rejects unsupported result shapes and never guesses a currency. Before production, verify account entitlement, exact response contract and actual financial settlement rules with Nuitée; no live account report or bank transfer is inferred by local tests.

## Acceptance
- Run npm run typecheck, npm test, npm run build:vinext.
- Run the bilingual Playwright finance test against a local test server with Chromium and mocked API responses.
- After an authorized migration/deployment, verify finance/owner visibility, other-role denials, usage aggregates, evidence revision history and export in Sandbox, without creating paid bookings.
