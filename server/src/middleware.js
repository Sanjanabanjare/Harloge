// Shared middleware: auth guards + async wrapper + error shape.
import { log } from './log.js';

export const ah = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function requireAuth(req, res, next) {
  if (req.session?.user) return next();
  return res.status(401).json({ ok: false, error: 'Please sign in to continue.' });
}

export function requireAdmin(req, res, next) {
  if (req.session?.user?.role === 'admin') return next();
  return res.status(403).json({ ok: false, error: 'Administrator access required.' });
}

// RBAC: allow any of the listed staff roles (admin always qualifies).
export function requireRole(...roles) {
  return (req, res, next) => {
    const r = req.session?.user?.role;
    if (r === 'admin' || roles.includes(r)) return next();
    return res.status(403).json({ ok: false, error: 'Insufficient permissions.' });
  };
}

export function requireVerified(req, res, next) {
  if (req.session?.user?.email_verified) return next();
  return res.status(403).json({ ok: false, error: 'Please verify your email address first.', code: 'UNVERIFIED' });
}

// CSRF defense-in-depth: for state-changing requests, when the browser sends
// an Origin/Referer header it must match this host. (SameSite=Lax cookies
// already block cross-site form POSTs; this blocks cross-origin fetch/XHR.)
export function csrfCheck(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  // Webhooks use HMAC signatures, not sessions — skip them.
  if (req.path.startsWith('/shop/webhooks/')) return next();
  const origin = req.get('origin') || req.get('referer');
  if (!origin) return next(); // non-browser clients (curl, apps) send neither
  let url;
  try { url = new URL(origin); } catch { return res.status(403).json({ ok: false, error: 'Forbidden.' }); }
  const host = req.get('host');
  if (url.host !== host) return res.status(403).json({ ok: false, error: 'Forbidden.' });
  next();
}

// Consistent error responses; never leak stack traces to clients.
export function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  log.error('api:error', { id: req.id, m: req.method, p: req.path,
    err: err.message, stack: process.env.NODE_ENV === 'production' ? undefined : err.stack });
  res.status(status).json({ ok: false, error: status === 500 ? 'Something went wrong. Please try again.' : err.message });
}

export function notFound(req, res) {
  res.status(404).json({ ok: false, error: 'Not found.' });
}
