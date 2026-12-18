# Archive note

This file is deployment guidance supplied in the ZIP. It does not mean hosting, TLS, backups, or monitoring have been provisioned. Confirm commands and environment values for the actual host before use.

# HORLOGE — Deployment Guide

Production readiness checklist and hosting instructions. Read with `SECURITY.md`.

## 1. Pre-flight checklist

- [ ] `SESSION_SECRET` — long random value (`openssl rand -hex 32`). The server
      **refuses to boot** in production without it.
- [ ] `COOKIE_SECURE=1` and `NODE_ENV=production`.
- [ ] `ADMIN_PASSWORD` changed from the default (or the seed admin removed).
- [ ] Real business details replace the fictional HORLOGE placeholders
      (footer in `assets/js/core.js`, `contact.html`, `story.html`, policies).
- [ ] Legal review of privacy/terms/cookie/refund policies (DPDP Act).
- [ ] Real email provider wired in `server/src/mail.js` (currently dev outbox).
- [ ] Razorpay live keys + `RAZORPAY_WEBHOOK_SECRET` (or stay in honest test mode).
- [ ] TLS termination (see §3), backups scheduled (§5), monitoring (§6).

## 2. Environment

Copy `server/.env.example` → `server/.env` and fill in. Never commit `.env`.

| Variable | Required | Notes |
|---|---|---|
| `SESSION_SECRET` | yes (prod) | Fail-fast if default in production |
| `COOKIE_SECURE` | yes (prod) | `1` behind HTTPS |
| `NODE_ENV` | yes | `production` enables JSON logs, hides stack traces |
| `PORT` | no | Default 8080 (bind behind a reverse proxy) |
| `DB_PATH` | no | Default `server/data/horloge.db` |
| `ADMIN_*` | on first boot | Seed admin; change immediately |
| `APP_VERSION` | no | Reported by `/api/health` |
| `LOG_LEVEL` | no | `info` in production by default |
| `RAZORPAY_*` | for live pay | Empty = honest test mode |
| `BACKUP_*` | for backups | See §5 |
| `RATE_LIMIT_API_MAX` | no | Default 300 req / 15 min |

## 3. Hosting architecture (recommended)

Single VPS (2 vCPU / 4 GB is ample) running:

```
Internet → Nginx (TLS, :443) → Node (127.0.0.1:8080)
```

**Nginx** (reverse proxy, static caching, TLS via Let's Encrypt):
```nginx
server {
  listen 443 ssl;
  server_name horloge.in;
  ssl_certificate /etc/letsencrypt/live/horloge.in/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/horloge.in/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```
`app.set('trust proxy', 1)` is already configured so `req.protocol` and
rate-limit IPs are correct behind the proxy.

**systemd** (`/etc/systemd/system/horloge.service`):
```ini
[Unit]
Description=HORLOGE boutique
After=network.target

[Service]
Type=simple
User=horloge
WorkingDirectory=/opt/horloge/server
EnvironmentFile=/opt/horloge/server/.env
ExecStart=/usr/bin/node src/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```
The app handles `SIGTERM`/`SIGINT` gracefully (drains connections, closes SQLite).

**Health check:** `GET /api/health` returns 200 with `{db:"ok"}` when healthy,
503 otherwise. Point your uptime monitor / load-balancer check at it.

## 4. Deployment & rollback

1. `git pull` (or copy the new build) on the server.
2. `cd server && npm ci --omit=dev`.
3. `node --check` is run by CI; re-run the API smoke tests if in doubt.
4. `systemctl restart horloge`.
5. Verify `/api/health` → 200 and `APP_VERSION` matches the release.

**Rollback:** SQLite schema uses `IF NOT EXISTS` / column-exists guards, so
migrations are forward-compatible. To roll back: check out the previous tag,
`npm ci`, restart. For data safety, restore from the latest backup
(`server/data/backups/horloge-YYYY-MM-DD.db`) if a migration misbehaves —
test the restore on a staging copy first.

## 5. Backups & disaster recovery

- **Daily:** `node server/scripts/backup.js` (cron or systemd timer).
  Uses SQLite's online backup API — consistent snapshot while running.
  Verifies `PRAGMA integrity_check` and rotates the last 14.
- **Off-site:** sync `BACKUP_DIR` to object storage (S3/rclone) daily.
- **Recovery:** stop the app, copy the backup over `DB_PATH`, restart,
  verify `/api/health`.
- **RPO/RTO target:** 24 h / 1 h on a single VPS. Document actuals once measured.

## 6. Monitoring & alerts (recommended, not bundled)

| Signal | Source | Alert threshold (suggestion) |
|---|---|---|
| Uptime | UptimeRobot / Better Uptime on `/api/health` | down > 2 min |
| 5xx rate | Structured logs (`lv:error`) | > 1% of requests / 5 min |
| Latency p95 | Reverse-proxy access log | > 2 s / 5 min |
| Disk | Node exporter / provider | > 80% |
| Rate-limit hits | 429 responses in logs | spike = possible abuse |

Logs are JSON lines in production (`LOG_LEVEL=info` default) — ship them to
your log aggregator. Secrets are never logged (`redact()` in `src/log.js`).

## 7. Scaling notes

Current scale target: single boutique, thousands of daily visitors — one Node
process + SQLite handles this comfortably. If you outgrow it:
1. Move sessions to Redis (the store is isolated in `sessionStore.js`).
2. Migrate SQLite → Postgres (data layer isolated in `db.js`).
3. Serve `assets/` from a CDN; keep `/api` on the origin.
4. Only then consider horizontal Node instances behind the proxy.

Do not add Redis/clustering pre-emptively — measure first.
# Archive note

This file is deployment guidance supplied in the ZIP. It does not mean hosting, TLS, backups, or monitoring have been provisioned. Confirm every command and environment value for the actual host before use.

