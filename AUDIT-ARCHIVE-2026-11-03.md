# HORLOGE — Full-Stack Production Audit (2026-11-03)

> **Archive provenance:** supplied inside `HORLOGE (2).zip`. Its statements marked verified and its claimed runtime/test evidence have not been independently reproduced in this merge. Use the current [AUDIT_REPORT.md](AUDIT_REPORT.md) for this workspace’s reviewed findings and validation status.

**Scope:** `~/workspace/horloge/` — 28 pages, 5 JS modules (~3,700 lines frontend),
Express 5 + SQLite backend (14 modules, 60+ endpoints, 19 tables).
**Method:** CLAUDE.md read first; every finding below was verified against actual
files (no assumptions). Findings marked **[VERIFIED]** were checked in code or by
running the server; **[RECOMMENDED]** items are proposals, not existing behavior.

---

## 1. System Design

**Current implementation [VERIFIED]:** Single-brand luxury watch boutique
("HORLOGE Genève"). Users: guests, customers (account holders), staff
(admin/manager). Core workflows: browse → product → cart → checkout → order →
tracking → returns; admin: catalogue/orders/customers/marketing/reports/audit.

**Working:** All workflows are implemented and were live-tested each round
(API flows, jsdom suites, headless-Chrome screenshots). Money math is integer
paise; orders are idempotent; stock decrements server-side.

**Missing:** No formal requirements doc beyond the briefs; non-functional
targets (latency, uptime SLO) are undocumented.

**Risks:** Fictional business details + brand stats must be replaced before
production; DPDP legal review pending (never claim compliance).

**Recommendations:**
- Document SLOs: p95 < 2s, 99.5% monthly uptime (single VPS is fine at this scale).
- Keep the "honest limits" discipline — it is a design feature, not a gap.

**Priority:** Medium · **Complexity:** Low (docs only)

---

## 2. System Architecture

**Current implementation [VERIFIED]:** Multi-page app (no SPA router), plain
HTML/CSS/JS, Express API under `/api/*` on the same origin (no CORS needed),
SQLite via `node:sqlite`. Frontend auto-detects backend (`/api/health` probe);
falls back to localStorage demo mode. Session cookies (httpOnly, SameSite=Lax).

**Working:** Clean separation: `data.js` (catalogue truth) / `core.js` (chrome +
state + API client) / `pages.js` (page controllers) / `watch3d.js` /
`frame-sequence.js`; backend split into routes/validate/middleware/db/upload/
catalog/config/mail/sessionStore/log.

**Missing / weaknesses:**
- No API versioning (`/api/v1`) — acceptable now, note for later.
- `pages.js` is 1,868 lines — largest module; works but is the natural split
  candidate if it grows further.
- No background-job mechanism (not needed yet — no email queue, no webhooks
  beyond Razorpay).

**Recommendations:** Keep the architecture. Split `pages.js` only when a new
feature forces it. Add `/api/v1` prefix only if a mobile app appears.
**Do not** migrate to Next.js/Postgres/Redis without measured need.

**Priority:** Low · **Complexity:** N/A (no change recommended)

---

## 3. Frontend Development

**Current implementation [VERIFIED]:** 28 pages; responsive (verified at
390/768/1440px — no layout issues found); reduced-motion respected; skip link,
focus rings, keyboard-operable payment radios, Esc-closes-modals; all images
have `alt`; icon buttons have `aria-label`s; `validateForm` used on 15 forms;
zero `console.*` in frontend; no dead buttons (all `href="#"` have JS handlers;
social links show an honest "opening soon" toast).

**Working:** Filters/sorts/search/chips/infinite scroll/mobile drawer; cart math;
checkout 4-step validation; 3D viewer + frame sequence; quiz scoring on real data.

**Missing / risks:**
- `--faint` text contrast ≈2.98:1 — **fails WCAG 2.2 AA** (needs ≥4.5:1).
  [VERIFIED in AUDIT_REPORT.md; emi has not approved the fix]
- Quick-view modal does not trap focus (Esc works, trap missing).
- 48 JPEG frames = 2.1 MB — largest frontend payload; no AVIF/WebP variants.
- Product images hotlinked from Unsplash (availability outside our control).

**Recommendations:**
- Raise `--faint` contrast (Critical for a11y, trivial code change — needs emi approval per standing rule).
- Add focus trap to modals (small).
- Self-host product images + AVIF/WebP + srcset (Medium; needs emi's image sourcing).

**Priority:** High (contrast) / Medium (images) · **Complexity:** Low / Medium

---

## 4. APIs & Backend Logic

**Current implementation [VERIFIED]:** 60+ endpoints across `auth/shop/account/admin`
routers. Zod validation on writes (`parse(res, schemas.*, req.body)` — 20 call
sites). Consistent `{ok, ...}` / `{ok:false, error}` shape; `ah()` async wrapper;
central `errorHandler` (generic 500 to client, detailed server log); `notFound`
for unknown `/api/*`.

**Working:** AuthN/Z on every protected route (verified: `router.use(requireAuth)`
on account, `requireRole('manager')` on admin, `requireAdmin` on settings/roles);
server-side price/stock/coupon/tax/shipping validation; idempotent orders;
webhook HMAC over raw body.

**Missing / risks:**
- No pagination on admin list endpoints (`/admin/orders`, `/admin/audit` —
  `LIMIT 200/100` caps exist; fine at current scale, will need cursor pagination
  past ~10k rows).
- `POST /shop/reviews` upsert path re-runs the verified-purchase check — correct.
- Minor: `GET /api/health` is unauthenticated by design (load-balancer need) — fine.

**Recommendations:** Add cursor pagination to admin lists when order volume
grows. Otherwise no changes.

**Priority:** Low · **Complexity:** Low (when needed)

---

## 5. Databases & Storage

**Current implementation [VERIFIED]:** 19 tables, `PRAGMA foreign_keys=ON`, WAL
mode. Indexes: `idx_orders_user`, `idx_orders_email`, `idx_reviews_product`,
`idx_audit_created`, `idx_returns_order`, `idx_tokens_user`, `idx_sessions_expires`.
Migrations are `IF NOT EXISTS` / column-exists guards (forward-compatible).

**Working:** Integrity enforced; money as integers; order snapshots; audit trail;
online backup script with integrity check + rotation (verified working).

**Missing / risks:**
- No index on `orders(status)` or `reviews(status)` — fine at boutique scale
  (hundreds–thousands of rows); revisit past ~50k rows.
- Backups are local-only until emi syncs `BACKUP_DIR` off-site (documented in
  DEPLOYMENT.md).
- Uploads live on local disk (`assets/uploads/`) — single-server assumption.

**Recommendations:** Off-site backup sync (emi's infra step). Add the two
status indexes only if slow queries are observed. No destructive changes needed.

**Priority:** Medium (off-site backup) · **Complexity:** Low

---

## 6. Authentication & Permissions

**Current implementation [VERIFIED]:** bcrypt-12; session regeneration on login
(fixation fix, verified rotating); 7-day rolling httpOnly SameSite=Lax cookies;
email verification (24h) + reset (1h, no enumeration); change-password;
constant-time-ish login compare; RBAC: customer/manager/admin with server-side
enforcement; role changes admin-only, cannot target self or other admins.

**Working:** Full flow tested live (register → verify → login → me → logout);
manager blocked from settings/roles (403 verified); admin panel login accepts
admin+manager; Settings tab hidden for managers.

**Missing / risks:**
- Email delivery is dev-only (outbox) — **password reset is unusable in production
  until a provider is wired** [VERIFIED in `mail.js`].
- No 2FA/TOTP (was considered; not required at this scale).
- No account lockout beyond rate limits (10 login attempts / 15 min is adequate).

**Recommendations:** Wire Resend/SES in `mail.js` before production (Critical
path dependency for auth). Nothing else.

**Priority:** Critical (email provider) · **Complexity:** Low (provider wiring)

---

## 7. Hosting & Cloud

**Current implementation [VERIFIED]:** Documented in `DEPLOYMENT.md`: single VPS
(2 vCPU/4 GB ample), Nginx TLS → Node 127.0.0.1:8080, systemd unit with
graceful shutdown, `/api/health` for checks. `trust proxy` configured.

**Working:** App handles SIGTERM/SIGINT (verified clean shutdown); config
fail-fast on default `SESSION_SECRET` in production (verified in code).

**Missing:** Actual hosting, domain, TLS certs, and off-site backups are
**emi's infrastructure steps** — documented, not faked.

**Recommendations:** Follow DEPLOYMENT.md §1–§6 when emi provisions the VPS.
No code changes needed.

**Priority:** High (when launching) · **Complexity:** Low (ops, not code)

---

## 8. CI/CD & Version Control

**Current implementation [VERIFIED]:** `.github/workflows/ci.yml` runs
`node --check` on all JS, boots the server, and runs API smoke tests (health
shape, CSRF 403, auth gates). `package-lock.json` exists (`npm ci` in CI).
`.gitignore` excludes `node_modules/`, `data/`, `.env`, uploads.

**Working:** CI workflow is authored and syntactically valid; smoke-test
assertions mirror the manual verifications already performed.

**Missing / risks:**
- **No git repo initialized** [VERIFIED — no `.git/` in project root]. CI has
  never run.
- No staging environment; deploy is `git pull` + `npm ci` + `systemctl restart`
  (documented rollback via previous tag + backup restore).

**Recommendations:**
1. `git init`, first commit, push to emi's remote (needs emi — **approval required**).
2. Then CI runs automatically on push/PR.

**Priority:** High · **Complexity:** Low (needs emi's remote)

---

## 9. Security

**Current implementation [VERIFIED]:** Full OWASP Top 10 review in `SECURITY.md`
(all 10 addressed). Highlights verified in code: parameterized SQL throughout;
`esc()` on interpolated HTML; Helmet + tuned CSP; `x-powered-by` disabled;
CSRF Origin/Referer check (verified 403 on evil origin); session fixation fix;
HMAC webhook; upload type/size/random-filename restrictions; secret scan clean;
`.env` gitignored.

**Working:** Everything above plus audit-logged admin mutations.

**Missing / risks:**
- `SESSION_SECRET`/`ADMIN_PASSWORD` defaults are only safe because of the
  production fail-fast — emi must still set real values (checklist in DEPLOYMENT.md).
- No WAF/bot management — acceptable at this scale.

**Recommendations:** None in code. Operational: set secrets, enable TLS.

**Priority:** Medium (operational) · **Complexity:** N/A

---

## 10. Rate Limiting

**Current implementation [VERIFIED]:** Login 10/15min; register 20/hr; password
reset 10/hr; uploads/reviews/contact/notify 60/hr; newsletter 20/hr; global API
guard 300/15min (tunable via `RATE_LIMIT_API_MAX`); `RateLimit-*` draft-7 headers;
JSON 429 bodies the frontend surfaces via toast.

**Working:** Limits are scoped to avoid breaking legitimate flows (generous on
reads, strict on auth).

**Missing:** Per-user (vs per-IP) limits — not needed behind a single boutique;
revisit if abuse appears.

**Recommendations:** None. Monitor 429 spikes in logs as an abuse signal.

**Priority:** Low · **Complexity:** N/A

---

## 11. Caching & CDN

**Current implementation [VERIFIED]:** HTML `no-cache`; `/assets/frames/`
immutable 1y; JS/CSS/uploads 1d (no content-hashed filenames, so 1y would be unsafe).
API responses uncached (correct — personalized/cart data).

**Working:** Strategy matches the asset mutability profile.

**Missing:** No CDN (single origin is fine at this scale); no Redis (correctly
avoided — nothing justifies it yet).

**Recommendations:** Add a CDN in front of `assets/` only when traffic warrants;
measure first. Do not add Redis pre-emptively.

**Priority:** Low · **Complexity:** Low (when needed)

---

## 12. Error Tracking & Logs

**Current implementation [VERIFIED]:** `src/log.js` — JSON lines in production,
human-readable in dev; `LOG_LEVEL` tunable; request ids on every request
(`x-request-id` header, verified); `redact()` prevents secret logging (verified
in code); error handler logs full detail server-side, generic message to client;
audit log for admin mutations.

**Working:** No passwords/tokens in logs (verified by code inspection).

**Missing:** No centralized aggregator or error-tracking service (Sentry) —
needs emi's account; documented as recommended in DEPLOYMENT.md.

**Recommendations:** Ship logs to an aggregator + add Sentry (or equivalent)
when live. Small code hook, mostly operational.

**Priority:** Medium · **Complexity:** Low

---

## 13. Monitoring & Alerts

**Current implementation [VERIFIED]:** `/api/health` (200 + `{db:"ok"}` /
503 when unhealthy — verified); structured logs carry status/latency per request.

**Working:** Health endpoint is load-balancer-ready.

**Missing:** No uptime monitor, no alerting, no dashboards — all need emi's
accounts (UptimeRobot/Better Uptime suggested in DEPLOYMENT.md with thresholds).

**Recommendations:** Operational only. Suggested thresholds are documented;
no code changes.

**Priority:** Medium (at launch) · **Complexity:** N/A (ops)

---

## 14. Testing

**Current implementation [VERIFIED]:** jsdom suites (catalogue/cart/checkout/
admin/quiz/compare — all passing when run); live API verifications each round
(idempotency, cancel 409, webhook 401/503, RBAC 403s, returns/tracking, CSRF);
headless-Chrome screenshots (responsive 390/768/1440, quiz); `node --check`
everywhere; CI smoke tests authored.

**Working:** Coverage is strong for a project this size; every shipped round
was verified, not asserted.

**Missing:**
- No persistent test suite in the repo (harnesses live in ephemeral `/tmp`).
- No automated E2E (Playwright) — manual screenshot passes substitute.
- Edge cases not covered: concurrent order for last stock item (SQLite
  serializes writes — safe, but unasserted); webhook replay.

**Recommendations:**
- Commit a `server/test/` smoke suite (promote the CI assertions into runnable files).
- Add a last-stock concurrency test when time permits.

**Priority:** Medium · **Complexity:** Medium

---

## 15. Scaling

**Current implementation [VERIFIED]:** Single Node process + SQLite (WAL).
Bottleneck analysis: DB writes serialize (fine for boutique order volume);
48-frame 2.1 MB sequence is the heaviest frontend payload; Three.js is
lazy-loaded per page.

**Working:** Adequate for thousands of daily visitors on a 2 vCPU VPS.

**Missing:** Nothing required now. Horizontal scaling would need: Redis
sessions → Postgres → CDN → multi-instance (documented in order in DEPLOYMENT.md §7).

**Recommendations:** Measure before scaling. Do not add complexity pre-emptively.

**Priority:** Low · **Complexity:** N/A (no change)

---

## 16. Additional Production Requirements

| Area | Status [VERIFIED] |
|---|---|
| SEO | Sitemap 33 URLs, robots, canonical/Twitter/OG, Organization/WebSite/Product/Breadcrumb JSON-LD. No SSR (static build — accepted). |
| Accessibility | Skip link, focus rings, keyboard radios, Esc modals, alt text, aria labels, reduced-motion. **Gap:** `--faint` contrast 2.98 (needs emi approval); modal focus trap missing. |
| Performance | srcset images, lazy loading, lazy 3D, no build deps, 2.8 MB total. Gap: 2.1 MB frame sequence; Unsplash hotlinking. |
| Data privacy | Zero trackers; data minimization; DPDP = **requires lawyer review** (never claim compliance). |
| Backup & recovery | Online backup + integrity + rotation verified; off-site sync is emi's step. |
| Dependency updates | 7 backend deps; `npm audit` in CI recommended. Zero frontend deps. |
| Documentation | README, CLAUDE.md, AUDIT_REPORT.md, DEPLOYMENT.md, SECURITY.md — current. |
| Configuration | `.env.example` documents all 13 variables; fail-fast on bad prod config. |
| Maintainability | Clear module split; the 1,868-line `pages.js` is the only smell — acceptable. |
| Deployment rollback | Documented (previous tag + backup restore). Untested end-to-end. |

---

## Prioritized Roadmap

### Critical (before production traffic)
1. **Wire real email provider** (`mail.js`) — password reset is unusable without it. *Depends on: emi's provider account.* Low complexity.
2. **Replace fictional business details** — footer, contact, story, policies. *Emi must supply real facts.* Low complexity.
3. **Legal review (DPDP)** — external counsel. *No code.*
4. **`git init` + first push** — unblocks CI. *Needs emi's remote.* Low complexity.
5. **Set production secrets + TLS + deploy per DEPLOYMENT.md** — operational.

### High
6. **Contrast fix** (`--faint` ≥ 4.5:1) — needs emi approval (standing rule). Trivial code.
7. **Live payments** (Razorpay keys + webhook secret) — test mode is honest but not revenue. *Needs emi's keys.*
8. **Off-site backup sync** — operational.
9. **Uptime monitoring + log aggregation** — operational.

### Medium
10. **Commit a persistent `server/test/` suite** (promote CI smoke assertions).
11. **Self-host product images** (+AVIF/WebP) — needs emi's image sourcing.
12. **Modal focus trap** — small a11y win.
13. **Sentry / error tracking** — operational.

### Low (when measured need appears)
14. Admin list pagination, status-column indexes, CDN, Postgres/Redis path, Playwright E2E.

**Dependency order:** 4 → CI runs → 1 → 5 → 6/7/8/9 → 10–13 → 14.
Items 2, 3 are emi-supplied inputs that gate launch, not code.

---

*No application code was modified to produce this audit (Phase 4 gate respected).
Awaiting emi's approval before any implementation.*
