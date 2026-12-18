// HORLOGE backend — Express + SQLite (node:sqlite), session auth.
// Serves the API under /api/* and the static boutique from the project root,
// so frontend + backend run on ONE port with no CORS needed.
//
//   npm install && npm start   ->   http://localhost:8080
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { seed, db } from './db.js';
import { log } from './log.js';
import { SqliteStore } from './sessionStore.js';
import { errorHandler, notFound, csrfCheck } from './middleware.js';
import authRoutes from './routes/auth.js';
import accountRoutes from './routes/account.js';
import shopRoutes from './routes/shop.js';
import adminRoutes from './routes/admin.js';
import apiRoutes from './routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..'); // horloge/ project root

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers (CSP tuned for: Google Fonts, Unsplash images, unpkg Three.js).
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com', 'https://checkout.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
      connectSrc: ["'self'", 'https://unpkg.com', 'https://api.razorpay.com'],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
    },
  },
  // importmap + module scripts need no 'unsafe-eval'.
}));

// Webhooks need the RAW body for HMAC verification — mount the raw parser for the
// webhook path BEFORE the JSON parser consumes the stream. The route re-parses it.
app.use('/api/shop/webhooks', express.raw({ type: 'application/json', limit: '100kb' }));
app.use(express.json({ limit: '100kb' }));
// Request ids for tracing; access log (structured, no sensitive data).
import { randomUUID } from 'node:crypto';
app.use((req, res, next) => {
  req.id = req.get('x-request-id') || randomUUID().slice(0, 8);
  res.set('x-request-id', req.id);
  const t0 = Date.now();
  res.on('finish', () => {
    log.info('http', { id: req.id, m: req.method, p: req.path,
      s: res.statusCode, ms: Date.now() - t0 });
  });
  next();
});

// CSRF: verify Origin/Referer on state-changing API requests (see middleware.js).
app.use('/api', csrfCheck);

// Sessions: httpOnly cookie, persisted in SQLite (survives restarts).
app.use(session({
  name: 'horloge.sid',
  secret: config.sessionSecret,
  store: new SqliteStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,           // set COOKIE_SECURE=1 behind HTTPS
    maxAge: 7 * 24 * 3600 * 1000,          // 7 days
  },
}));

// Rate limits (auth + expensive endpoints). Tunables via env for tests.
const apiMax = Number(process.env.RATE_LIMIT_API_MAX || 300);
const strict = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many attempts. Please wait a few minutes.' } });
const apiGuard = rateLimit({ windowMs: 15 * 60 * 1000, max: apiMax, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many requests. Please slow down.' } });
app.use('/api/auth/login', strict);
app.use('/api/auth/register', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many registrations from this address.' } }));
app.use('/api/auth/password/', rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many reset attempts. Try again later.' } }));
// Expensive / abuse-prone endpoints.
const writeGuard = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many requests. Please try again later.' } });
app.use('/api/admin/upload', writeGuard);
app.use('/api/account/upload', writeGuard);
app.use('/api/shop/reviews', writeGuard);
app.use('/api/shop/contact', writeGuard);
app.use('/api/shop/notify', writeGuard);
app.use('/api/shop/price-alert', writeGuard);
app.use('/api/shop/newsletter', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: 'draft-7',
  message: { ok: false, error: 'Too many signups. Please try again later.' } }));
app.use('/api/', apiGuard);

// API routes
app.get('/api/health', (req, res) => {
  let dbOk = true, dbError;
  try { db.prepare('SELECT 1').get(); } catch (e) { dbOk = false; dbError = e.message; }
  const healthy = dbOk;
  res.status(healthy ? 200 : 503).json({
    ok: healthy, backend: true, env: config.env,
    version: process.env.APP_VERSION || '1.0.0',
    uptime_s: Math.round(process.uptime()),
    db: dbOk ? 'ok' : `error: ${dbError}`,
    time: new Date().toISOString(),
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/account', accountRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/admin', adminRoutes);
// REST-style aliases from the merged API collection. Existing canonical
// /shop, /account and /admin routes remain the source of truth.
app.use('/api', apiRoutes);
app.use('/api/', notFound);

// SECURITY (2026-11-03 audit): never serve server internals over HTTP.
// express.static below serves the project root; without this guard,
// GET /server/data/horloge.db would download the live database.
// This must run BEFORE the static mount.
app.use('/server', (req, res) => res.status(404).json({ ok: false, error: 'Not found.' }));

// Static boutique (frontend). Served AFTER /api so API routes win.
// Caching: HTML is never cached (always revalidate); immutable frame assets
// cache for a year; uploads/JS/CSS for a day (no content-hashed filenames).
app.use(express.static(ROOT, {
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.set('Cache-Control', 'no-cache');
    } else if (filePath.includes('/assets/frames/')) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.set('Cache-Control', 'public, max-age=86400');
    }
  },
}));
// SPA-ish fallback for page URLs without .html is intentionally NOT added:
// every page is a real file; unknown paths get the branded 404 page.
app.use((req, res, next) => {
  if (req.method === 'GET' && req.accepts('html')) return res.status(404).sendFile(path.join(ROOT, '404.html'));
  next();
});

app.use(errorHandler);

await seed();

const server = app.listen(config.port, () => {
  log.info('boot', { port: config.port, env: config.env,
    version: process.env.APP_VERSION || '1.0.0' });
  console.log(`HORLOGE boutique + API running at http://localhost:${config.port} (${config.env})`);
  console.log(`Admin: ${config.adminEmail} (set ADMIN_PASSWORD env to change)`);
});

// Graceful shutdown: stop accepting, drain, then close the DB.
let shutting = false;
function shutdown(sig) {
  if (shutting) return; shutting = true;
  log.info('shutdown', { signal: sig });
  server.close(() => {
    try { db.close(); } catch (e) {}
    log.info('shutdown', { done: true });
    process.exit(0);
  });
  setTimeout(() => { log.warn('shutdown', { forced: true }); process.exit(1); }, 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
