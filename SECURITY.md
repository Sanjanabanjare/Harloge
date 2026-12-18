# Archive note

This security checklist came from the supplied ZIP. Its “addressed” statements are not a current certification; see `AUDIT_REPORT.md` for source review and unverified items.

# HORLOGE — Security Notes

Threat model: single-brand boutique, session-cookie auth, SQLite. Attackers are
opportunistic bots and curious users — not nation-states. Priorities: protect
customer accounts, prevent order/payment fraud, keep admin locked down.

## OWASP Top 10 — status

| Risk | Status |
|---|---|
| A01 Broken Access Control | ✅ All admin routes check `role` **server-side** (`requireRole`/`requireAdmin`); users touch only their own rows (user_id from session); role changes are admin-only and cannot target self or other admins. Frontend gates are cosmetic. |
| A02 Cryptographic Failures | ✅ bcrypt-12 passwords; email tokens SHA-256-hashed at rest with expiries; `COOKIE_SECURE=1` required in prod; `SESSION_SECRET` fail-fast in prod. ⚠️ TLS terminates at the reverse proxy (see DEPLOYMENT.md). |
| A03 Injection | ✅ All SQL is parameterized (`node:sqlite` prepared statements); no string-built queries except `VACUUM INTO` with quoted path in the backup script (local admin use). All Zod-validated input; `esc()` on every interpolated string in HTML. |
| A04 Insecure Design | ✅ Server re-validates prices/stock/coupons/tax/shipping on every order; idempotency keys prevent double-charge; refunds restore stock; rate limits on auth + expensive endpoints. |
| A05 Security Misconfiguration | ✅ Helmet + tuned CSP; `x-powered-by` disabled; `trust proxy` set for correct IP/protocol; `.env` gitignored; `.env.example` documents everything. |
| A06 Vulnerable Components | ✅ Minimal deps (express, bcryptjs, zod, multer, helmet, express-session, express-rate-limit). Run `npm audit` in CI; update on advisories. No frontend build deps at all. |
| A07 Auth Failures | ✅ Session regeneration on login (fixation); 7-day rolling httpOnly SameSite=Lax cookies; constant-time-ish login compare (no user enumeration); strict rate limits on login/register/reset; min 8-char passwords. |
| A08 Software/Data Integrity | ✅ Razorpay webhook HMAC-SHA256 over **raw body** (parser mounted before JSON); no CDN-executed build artifacts; uploads restricted to images, 5 MB, random filenames, served as static files (not executed). |
| A09 Logging Failures | ✅ Structured logs with request ids; `redact()` prevents secret logging; audit log for all admin mutations. Ship logs to an aggregator in prod. |
| A10 SSRF | N/A — the server makes no outbound requests except the (unwired) email hook. |

## CSRF

- `SameSite=Lax` cookies block cross-site form POSTs.
- **Plus** `csrfCheck` middleware: state-changing API requests carrying an
  `Origin`/`Referer` header must match the request host (blocks cross-origin
  fetch/XHR). Webhooks skip it (HMAC instead).

## Rate limiting

| Scope | Limit |
|---|---|
| Login | 10 / 15 min |
| Register | 20 / hour |
| Password reset | 10 / hour |
| Uploads / reviews / contact / notify | 60 / hour |
| Newsletter | 20 / hour |
| All `/api/*` | 300 / 15 min (tunable via `RATE_LIMIT_API_MAX`) |

429 responses use `standardHeaders: 'draft-7'` (`RateLimit-*` headers).

## Incident response (outline)

1. **Suspected breach:** rotate `SESSION_SECRET` (invalidates all sessions),
   force password resets, inspect `audit_logs` for the actor/time window.
2. **Abuse:** tighten `RATE_LIMIT_API_MAX`, block IPs at the proxy, review logs.
3. **Data:** restore from the latest verified backup; integrity-check before serving.
4. **Disclose** per your legal counsel's guidance (DPDP breach-notification duties).

## Remaining risks (accepted / pending)

- Email delivery is dev-only — password-reset links print to console in dev.
  Wire a real provider before production or resets are unusable.
- Payments are test-mode — no real money moves; wire Razorpay keys + webhook
  secret before accepting payment.
- Fictional business details must be replaced; DPDP needs lawyer review.
- No WAF/bot management — acceptable at this scale; add if abuse appears.
# Archive note

This security checklist came from the supplied ZIP. Its “addressed” statements are not a current certification; see `AUDIT_REPORT.md` for the source review and unverified items.

