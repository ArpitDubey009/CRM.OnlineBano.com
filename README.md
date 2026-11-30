# OnlineBanoCRM v2.0

Multi-tenant lead CRM implementing the Production Implementation Plan v2.0.
One Express process serves the React SPA **and** `/api/v1` — modular monolith, MySQL/MariaDB, in-process job worker + scheduler.

## Live demo accounts

| Role | Username | Password | Lands on |
|---|---|---|---|
| SuperAdmin | `superadmin` | `SuperAdmin@123` | Platform console (clients, affiliates, integration health, audit) |
| Admin — Sharma Electronics (1-year plan) | `admin` | `Admin@12345` | Dashboard, 220 leads |
| Admin — Verma Interiors (1-month plan, expires in 2 days → T-3 alert demo) | `admin2` | `Admin@12345` | Dashboard, 90 leads |
| Employee (Sharma) | `priya` / `rahul` | `Employee@123` | Lead pool (claim → remark → status) |
| Employee (Verma) | `amit` / `neha_e` | `Employee@123` | Lead pool |

> Login limiter: 10 attempts/min per IP. Employees are single-session: a second login kills the first.

## What to try

1. **Claim race** — open Leads as `priya` and `rahul` in two browsers, claim the same lead: exactly one wins, the other gets “already claimed”.
2. **Lead ingestion** — Admin → Integrations → Website: copy the capture key and POST a lead (or use the built-in “Send test lead”); Meta/WhatsApp cards include a signed demo simulator. Duplicate phones/emails are merged and logged, never duplicated.
3. **CSV import** — Admin → Import: upload → column mapping preview → commit with per-row dedupe report.
4. **SuperAdmin** — create a client (plan 1m/6m/1y/never), suspend/reactivate (sessions die instantly), extend expiry, approve affiliates, replay dead webhook events, browse the append-only audit log.
5. **Presence** — employee dots go grey ~90 s after their tab closes (30 s heartbeat).
6. **Theme** — light/dark toggle, persisted per browser.

## Architecture (per plan v2.0)

```
web/    React 18 + Vite + TS SPA (lazy charts, glass design system)
api/    Express + TS: HTTP → services → repositories (tenant-scoped SQL)
        ingestion inbox (integration_events) → MySQL jobs queue (FOR UPDATE SKIP LOCKED)
        → canonical pipeline (normalize → dedupe → claim-ready) with backoff 1m/5m/30m/2h/12h → dead
shared/ Zod schemas, DTOs, normalizers (+91 phone, email), platform registry
```

- **Auth**: 15-min access JWT + rotating 30-day refresh (reuse detection revokes the family), HttpOnly cookies, CSRF via `X-Requested-With` + same-host Origin, argon2id, lockout 5 fails/15 min, `session_version` kill-switch.
- **Tenancy**: every query is tenant-scoped; cross-tenant access returns 404. Max 2 employees per tenant. Plans 1m/6m/1y/never; T-3 expiry alerts at 07:00 IST.
- **Security**: AES-256-GCM secret vault, HMAC-verified Meta/WhatsApp webhooks, honeypot + idempotency keys on public capture, CSV formula-injection guard, append-only audit, DPDP-ready consent records + lead erasure.
- **Ops**: `/health`, `/ready`, `/version`; graceful shutdown; pino JSON logs with request IDs.

## Run it

```bash
npm install
cp api/.env.example api/.env   # edit DB creds, JWT_SECRET, TOKEN_ENC_KEY
npm run migrate && npm run seed
npm run build                  # shared → api → web
npm start                      # Express on :4000 serves SPA + API
```

Smoke suite (50 live checks — auth, tenancy, races, webhooks, replay, suspension, exports):

```bash
cd api && node test/smoke.mjs
```

## Environment notes

- `COOKIE_SAMESITE=none` + `COOKIE_SECURE=true` + `FRAME_ANCESTORS="https:"` are required when embedding behind an HTTPS proxy/iframe (cookies are `Partitioned`).
- `WEB_DIST` defaults to `../web/dist` relative to the process CWD (`api/`).
- MariaDB ≥ 10.6 (uses `FOR UPDATE SKIP LOCKED`). Node ≥ 20.
