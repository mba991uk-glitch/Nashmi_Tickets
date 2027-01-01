# Nashmi Tickets — repository guide

Travel booking platform (Next.js App Router on Cloudflare Workers + Neon Postgres).

## Commands

| Task | Command |
| --- | --- |
| Type check | `npm run typecheck` (or `npx tsc --noEmit`) |
| Unit/integration tests | `npx vitest run` |
| Single test file | `npx vitest run tests/<name>.test.ts` |
| End-to-end (needs a running server) | `npx playwright test` |
| Lint/build | `npm run build` |

Tests run against in-process Postgres (`@electric-sql/pglite`) and apply `migrations/*.sql`
in order, so a schema change needs a matching migration or the tests that create their own
database will fail.

## Conventions

- Financial state changes are optimistic-concurrency updates: read a row, then update with
  equality predicates on `status`, `paymentStatus` and `updatedAt`. Never replace them with a
  blind update, and never retry a provider *write* (Book, cancel); retry only reads.
- An event is a signal, not proof. Amounts, refunds and confirmation state always come from a
  provider `GET`, never from a webhook body or a browser redirect.
- All PII and provider-private data is stored with `seal()`/`unseal()` (AES-GCM). Do not add a
  plaintext column for customer data.
- Use `equalSecret()` from `src/server/security/session.ts` for every secret/hash comparison.
  Do not write new `timingSafeEqual` wrappers.
- Identity hashes are `hash("email:" + email.trim().toLowerCase())`. Normalise inside the
  module that computes the hash, not only at the HTTP edge.
- Abusive-traffic budgets key on a verified customer identity when available, otherwise on
  the connection address (`cf-connecting-ip`), or a shared `unknown` bucket if neither is available.
  Never key a budget on a cookie alone: the caller can drop it.
- Error responses must stay generic (`errorResponse`). Log codes and status numbers, never
  payloads, passenger data or credentials.
- Request bodies are read with `boundedBody()`; do not call `req.text()` on an unbounded body.

## Security posture notes

- Request budgets are layered: discovery and paid search/verify/checkout have a per-caller
  limit plus a shared ceiling. Guest traffic can use up to 80% of these ceilings; keep the
  other 20% for verified customers. Authentication sends and verification have separate
  ceilings. Protected booking/payment and admin routes use separate per-caller limits,
  not the discovery ceiling; their authorization is unchanged.
- Responses ship HSTS, COOP, CORP, `X-Frame-Options: DENY`, `nosniff` and a restrictive CSP.
  `script-src`/`style-src` still carry `'unsafe-inline'` because the App Router streams inline
  scripts and components use inline `style` attributes; removing it needs nonce middleware.
  Cookies are `httpOnly` + `Secure` (production or https `APP_URL`) but not `__Host-` prefixed:
  renaming them would invalidate every live session, so it is a planned migration, not a patch.
- The hotel invoice endpoint (`api.wlbl.cloud`) accepts its key **only** as the documented `key`
  query parameter; an `X-API-Key` header answers "Project not found". The residual exposure in
  the provider's access logs can only be removed by the provider adding header auth.

## Accepted trade-offs (do not "fix" without a design decision)

- **CSP keeps `script-src 'unsafe-inline'`**: the App Router streams its payload through inline
  scripts and `layout.tsx` installs an inline bootstrap. Removing it requires nonce middleware.
- **`PII_ENCRYPTION_KEY` has no key version**: rotating it makes existing sealed records
  unreadable. A rotation needs a re-encryption migration first.
- **One `nt_session` owner cookie per browser**: signing out of a customer account also ends an
  admin session in the same browser. Admin sessions are bound to that owner on purpose, which is
  what prevents a copied admin cookie from being replayed in another browser.
- **`NUITEE_WEBHOOK_TOKEN` / signing secret are read from `process.env` directly** in
  `src/server/booking/webhook.ts` so a webhook can be verified even when config validation fails.
- **`ADMIN_ACCESS_HASH` bootstrap is an unsalted SHA-256 digest**: the access code itself must be
  a fresh random value of at least 20 characters, generated and stored out of band.
