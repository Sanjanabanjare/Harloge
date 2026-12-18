# HORLOGE — persistent project context

Updated 2026-11-03 after merging `HORLOGE (2).zip`. Read this file and the current source before changes. `AUDIT_REPORT.md` describes this workspace’s source review; `AUDIT-ARCHIVE-2026-11-03.md` and `QA-REPORT-2026-11-03.md` are supplied archive documents whose validation claims have not been reproduced here.

## Project overview

HORLOGE “Beyond Time” is a premium watch storefront/demo. Existing project notes describe the Geneva origin/story and business identity as fictional placeholders; confirm all such claims with the owner before real commerce. Checkout remains a simulation. Do not represent this as ready to accept live orders or payments.

## Technology and architecture

- Frontend: 31 HTML pages; plain CSS/JavaScript, no framework/build step found. Shared styles: `assets/css/main.css`; JS modules: `assets/js/data.js`, `core.js`, `pages.js`, `watch3d.js`, `frame-sequence.js`; 48 exploded-view JPEG frames.
- Pages include home, watches, product/collection pages, comparison, new arrivals, watch finder and quiz, buying/care/warranty guides, account/admin, cart/checkout/invoice, contact/FAQ, policies and 404.
- Backend: Node.js ES modules, Express 5, built-in `node:sqlite`, express-session with SQLite store, bcryptjs, Zod, Helmet, express-rate-limit and multer. Code is under `server/src/`; dependencies and lockfile under `server/`.
- DB: SQLite at `server/data/horloge.db` unless `DB_PATH` overrides. Schema covers accounts/tokens, addresses, carts, wishlist, orders, coupons, product overrides, newsletter, reviews/votes, stock notices, settings, messages, audit events, returns, outbox and sessions. It also includes normalized commerce tables for roles, brands/categories/products/variants, product media/specifications, warehouses/inventory, cart and wishlist items, order items, payments/shipments, coupon usage, refunds, notifications, price history, and stock movements. Existing API tables are extended additively with aliases such as `orders.order_number`/`total` and `addresses.address`/`pincode`; legacy API columns remain in use.
- Browser calls same-origin `/api/*`. `core.js` probes `/api/health` and uses server persistence when available; some demo flows fall back to localStorage when it is unavailable. Do not rely on fallback as production auth or payment processing.
- `server/src/index.js` currently blocks `/server/*` before the static root mount. The mount still serves `ROOT`; keep the deny rule ahead of it and prefer restricting static serving to explicit public files. This was not runtime-tested after merge.

## Main workflows and endpoints

- `/api/auth`: register, sign-in/out, session, email verification, password change/reset.
- `/api/shop`: catalogue, coupons, settings, newsletter/contact/stock notifications, reviews and Razorpay webhook.
- `/api/account`: profile, addresses, wishlist, cart, orders, returns and account deletion; order creation requires verified email.
- `/api/admin`: manager-gated product/order/customer/coupon/review/upload/report/return/audit operations; settings and role changes are admin-only.
- `/api/health`: DB-aware health response. See `server/src/routes/*.js` for the complete route list.

## Features present in merged source

Search and product discovery; filters/sorting; compare; finder and quiz; 3D watch views; cart/wishlist; local/server account state; verified-buyer reviews with optional photo upload and helpful votes; coupons; new arrivals; order history, tracking, cancellation/return and printable invoice; admin inventory/orders/customers/settings/reviews/reports/audit; newsletter/contact; test-mode checkout; DB backup script; security/rate-limit/CSRF middleware; CI workflow; reliability-test file.

Feature presence does not imply production readiness or successful runtime verification. The supplied QA report claims 21 passing cases, but this merge did not rerun them.

## Setup and configuration

From `server/`, `npm start` starts the service; `npm run seed` runs seed setup. `server/package.json` has no `test` script; the supplied suite can be invoked with `node --test test/qa-reliability.test.mjs` from `server/` after dependencies are installed. Do not claim it passes without executing it in a safe test environment.

Configuration includes `PORT`, `NODE_ENV`, `DB_PATH`, `SESSION_SECRET`, `COOKIE_SECURE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, rate-limit/log levels, payment-webhook variables and backup settings. `.env.example` is a template; replace every example value for production. The database path uses `fileURLToPath` so directories containing spaces resolve correctly.

Root `.gitignore`, `.github/workflows/ci.yml`, `DEPLOYMENT.md`, `SECURITY.md`, `server/scripts/backup.js`, and `server/test/qa-reliability.test.mjs` were merged from the supplied ZIP. CI and backup have not been run here. `DEPLOYMENT.md` is guidance, not proof of a deployed host, TLS, off-site backup or monitoring.

## Current risks / release blockers

See `AUDIT_REPORT.md` for severity and source references. Most important:

1. Static server path guard was added from the ZIP to block `/server/*`; no HTTP regression test was run in this merge. Keep private files inaccessible and consider a dedicated public root.
2. Code still defaults to a known administrator password (`server/src/config.js`); production checks only the session secret. Require unique admin credentials before deployment.
3. Checkout creates a new idempotency key for each attempt, so an ambiguous response followed by another click can bypass deduplication and create another order.
4. Orders are created as Confirmed with synthetic transaction IDs; payment is simulated. No real capture/refund/reconciliation flow exists.
5. `COOKIE_SECURE` remains opt-in; enforce HTTPS and secure cookies in production.
6. Order/inventory/cart and cancellation/refund writes are not all in explicit database transactions. Account deletion path needs careful validation, including its behavior with existing reviews.
7. Privacy, payment security, business identity, product story/specs, warranty/returns and retention claims require verification. No actual provider, production email, hosting, off-site backup, monitoring, or live payment configuration is established.
8. `--faint` contrast and modal focus behavior need WCAG validation. Inline script/style allowances remain in CSP.

## Roadmap

P0: enforce unique production admin secrets, secure cookie/TLS config, verify static deny behavior, stable checkout idempotency and safe payment states. P1: transactional order/stock/cancel/refund writes; validate account deletion and uploads; add test coverage for the merged source. P2: verify legal/business facts, implement retention/rights/grievance/email processes, improve accessibility and test with assistive tech. P3: run CI, backup/restore, dependency/secret scans; configure deployment, monitoring, off-site backups and documented rollback; measure performance before scaling.

## Working rules

- Preserve existing behavior unless the user requests a change; inspect architecture first.
- Never claim features, tests, legal compliance, source rights, security controls or production infrastructure without evidence.
- Keep demo behavior visibly distinct from real commerce. Never expose credentials or print secret values.
- Use non-production fixtures for security/reliability work. Do not run destructive or external service checks without authorization.
- Update this document and audit status when verified source, dependencies, tests or deployment state changes.

## Merge record

On 2026-11-03, merged the supplied ZIP’s UI, pages, backend hardening, uploads/reviews/account features, CI workflow, backup tooling, test file and operational documents. Preserved the existing `finder.html`, `warranty.html`, project-specific product data and current `AUDIT_REPORT.md`; ported the finder controller into merged `pages.js`. Excluded the ZIP’s 8-byte PNG upload artifact. The archive QA suite and all merged runtime changes remain unverified in this workspace.

## 3D watch upgrade record

On 2026-11-30, rebuilt the procedural watch in `assets/js/watch3d.js` (public API and part names unchanged): hinged 5-column link bracelet (individual links, polished/brushed finishes, taper, clasp) with a spring-damper chain physics layer; brushed + polished case, fluted bezel, crown, lugs; sunburst/guilloché dial with applied indices, lume, date window and moonphase; faceted dauphine hands with lume, 8 Hz escapement-style seconds hand; reflection-shell sapphire crystal; visible movement (gears, balance, rotor); custom studio lighting environment. The home scroll stage now renders the film live (`Watch3D.explodeScroll`) with the 48 JPEGs as automatic fallback (`index.html`, `#seqLive` in `main.css`). Hero slides use bracelet finishes; callout copy updated (Rose-Gold Case, Link Bracelet). `scripts/render-frames/` rewritten (no hard-coded paths) and shares the shot definition with the live stage.

Verification status: syntax-checked, and every product configuration was executed against a functional mock of Three.js (no runtime errors; chain physics responds and stays stable). NOT verified: actual GPU rendering — no browser/WebGL/Three.js was available in the authoring environment. Visual tuning (metal colours, env intensity, dial contrast) and the fallback frames in `assets/frames/explode/` (still the old model) need a pass on a real browser: run `scripts/render-frames/render-all.js` to regenerate them.

Luxury-detail pass (same day): cyclops date lens, engraved rehaut/caseback/crown/clasp, AR-coating iridescence on the crystal, hairspring, bracelet hinge-pin heads, micro-wear on polished metal, and a moving light sweep (hero + scroll). Each decoration is wrapped so a failure skips it instead of breaking the watch. Same verification status: mock-executed only, not GPU-rendered.

Viewer features pass (2026-11-30): product page gains Night view (lume glow), lighting presets (Studio/Dramatic/Daylight), Save image (transparent PNG) and, on chrono references, a working chronograph (Start/Stop/Resume + Reset with pusher animation; reset ignored while running). Model: `watch.chrono`, `watch.mats.lumeMat`; viewer API: `setNight`, `setLighting`, `cycleLighting`, `snapshot`, `chrono`. UI wired in `product.html` + `pages.js`. Verified by driving the viewer loop and every new API against a mock renderer; not GPU-rendered.

Dial fix + preview (2026-12-05): the sunburst texture was rendered in headless Chromium for the first time and looked like coarse pie slices; replaced with soft broad lobes + a fine 120-wedge fan + hairline streaks. Added `preview.html` (project root) — a one-page 3D viewer with all five sample watches and every viewer feature; serve the project over http (e.g. `node server/...` or `python3 -m http.server`) and open /preview.html. The 3D scene itself is still not GPU-verified.

Configurator + set-time pass (2026-12-05): viewer API gains `configure({finish,dial,strapType,leather,hands})` (rebuilds the watch in place; camera, lighting, night, explode and live/showroom time survive), `setTimeMode(on)` (crown pulls out, seconds hand + balance stop — "hacking" — and horizontal drag winds the hands; the crown spins), `config()`. Palettes: `Watch3D.FINISHES/DIALS/LEATHERS`, `Watch3D.resolveCfg(base, opts)`. `api.chrono` and `setVariant` now delegate to the current watch so rebuilds never leave stale references. `preview.html` is now a configurator (case finish, dial, bracelet/leather, five base watches) whose state lives in the URL hash for shareable links; product page gets a "Set time" button. Verification: 33 mock-driven checks (rebuild/disposal, cfg merging, hacking, drag maths, persistence through rebuilds) + 10-config regression; NOT GPU-rendered.
