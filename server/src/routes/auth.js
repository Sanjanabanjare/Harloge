// Authentication: register, login, logout, session check,
// email verification, password reset. All state-changing auth endpoints
// are rate-limited (see index.js).
import { Router } from 'express';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, uid, findUserByEmail, findUserById, publicUser, createUser, verifyPassword, setPassword, seed } from '../db.js';
import { verificationEmail, resetEmail } from '../mail.js';
import { config } from '../config.js';
import { schemas, parse } from '../validate.js';
import { ah } from '../middleware.js';

const router = Router();
const sha = s => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('hex');

function setLoginSession(req, user) {
  // Regenerate the session id on login to prevent session fixation.
  return new Promise((resolve, reject) => {
    req.session.regenerate(err => {
      if (err) return reject(err);
      req.session.user = { id: user.id, name: user.name, email: user.email,
                           role: user.role, email_verified: !!user.email_verified };
      resolve();
    });
  });
}

function issueEmailToken(userId, type, hours) {
  const token = newToken();
  const expires = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  db.prepare(`INSERT INTO email_tokens (id, user_id, type, token_hash, expires_at)
              VALUES (?, ?, ?, ?, ?)`)
    .run(uid(), userId, type, sha(token), expires);
  return token;
}

function consumeEmailToken(token, type) {
  const row = db.prepare(`SELECT * FROM email_tokens WHERE token_hash = ? AND type = ? AND used = 0`)
    .get(sha(token), type);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  db.prepare('UPDATE email_tokens SET used = 1 WHERE id = ?').run(row.id);
  return row;
}

// ---- register ----
router.post('/register', ah(async (req, res) => {
  const data = parse(res, schemas.register, req.body);
  if (!data) return;
  if (findUserByEmail(data.email)) {
    return res.status(409).json({ ok: false, error: 'An account with this email already exists.' });
  }
  const user = await createUser(data);
  const token = issueEmailToken(user.id, 'verify', 24);
  const link = `${req.protocol}://${req.get('host')}/account.html?verify=${token}`;
  verificationEmail(user.email, link);
  await setLoginSession(req, user);
  res.status(201).json({ ok: true, user: publicUser(user),
    ...(config.env !== 'production' ? { devVerificationUrl: link } : {}) });
}));

// ---- login ----
router.post('/login', ah(async (req, res) => {
  const data = parse(res, schemas.login, req.body);
  if (!data) return;
  const user = findUserByEmail(data.email);
  // Constant-time-ish: always run a compare to avoid user-enumeration timing.
  const ok = user ? await verifyPassword(user, data.password)
                  : await bcrypt.compare(data.password, '$2b$12$invalidinvalidinvalidinvalidinvali');
  if (!user || !ok) {
    return res.status(401).json({ ok: false, error: 'Email or password is incorrect.' });
  }
  await setLoginSession(req, user);
  res.json({ ok: true, user: publicUser(user) });
}));

// ---- logout (destroys server session) ----
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('horloge.sid');
    res.json({ ok: true });
  });
});

// ---- current session ----
router.get('/me', (req, res) => {
  const u = req.session?.user;
  if (!u) return res.json({ ok: true, user: null });
  // Refresh from DB so role/verified changes apply immediately.
  const fresh = findUserById(u.id);
  if (!fresh) { req.session.destroy(() => {}); return res.json({ ok: true, user: null }); }
  req.session.user = { id: fresh.id, name: fresh.name, email: fresh.email,
                       role: fresh.role, email_verified: !!fresh.email_verified };
  res.json({ ok: true, user: publicUser(fresh) });
});

// ---- resend verification email ----
router.post('/verify/request', ah(async (req, res) => {
  const u = req.session?.user;
  if (!u) return res.status(401).json({ ok: false, error: 'Please sign in first.' });
  const user = findUserById(u.id);
  if (user.email_verified) return res.json({ ok: true, already: true });
  const token = issueEmailToken(user.id, 'verify', 24);
  const link = `${req.protocol}://${req.get('host')}/account.html?verify=${token}`;
  verificationEmail(user.email, link);
  res.json({ ok: true, ...(config.env !== 'production' ? { devVerificationUrl: link } : {}) });
}));

// ---- consume verification token ----
router.post('/verify/confirm', ah(async (req, res) => {
  const token = String(req.body?.token || '');
  if (token.length < 10) return res.status(400).json({ ok: false, error: 'Invalid verification link.' });
  const row = consumeEmailToken(token, 'verify');
  if (!row) return res.status(400).json({ ok: false, error: 'This link is invalid or has expired.' });
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.user_id);
  const user = findUserById(row.user_id);
  if (req.session?.user?.id === user.id) {
    req.session.user.email_verified = true;
  }
  res.json({ ok: true, user: publicUser(user) });
}));

// ---- change password (signed in, must know current password) ----
router.post('/password/change', ah(async (req, res) => {
  const u = req.session?.user;
  if (!u) return res.status(401).json({ ok: false, error: 'Please sign in first.' });
  const cur = String(req.body?.currentPassword || '');
  const pw = String(req.body?.newPassword || '');
  if (pw.length < 8 || pw.length > 128) {
    return res.status(400).json({ ok: false, error: 'New password must be at least 8 characters.' });
  }
  const user = findUserById(u.id);
  if (!user || !(await verifyPassword(user, cur))) {
    return res.status(401).json({ ok: false, error: 'Your current password is incorrect.' });
  }
  await setPassword(user.id, pw);
  // SECURITY (2026-11-03 audit): invalidate all other sessions so a stolen
  // session cannot survive the victim's password change (matches reset flow).
  // The current session is kept so the user stays signed in.
  const currentSid = req.sessionID;
  const sessions = db.prepare('SELECT sid, sess FROM sessions').all();
  for (const s of sessions) {
    if (s.sid === currentSid) continue;
    try { if (JSON.parse(s.sess)?.user?.id === user.id) db.prepare('DELETE FROM sessions WHERE sid = ?').run(s.sid); } catch {}
  }
  res.json({ ok: true });
}));

// ---- password reset: request (always 200 — no account enumeration) ----
router.post('/password/request', ah(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = email ? findUserByEmail(email) : null;
  if (user) {
    // Invalidate older reset tokens for this user.
    db.prepare("UPDATE email_tokens SET used = 1 WHERE user_id = ? AND type = 'reset' AND used = 0").run(user.id);
    const token = issueEmailToken(user.id, 'reset', 1);
    const link = `${req.protocol}://${req.get('host')}/account.html?reset=${token}`;
    resetEmail(user.email, link);
    if (config.env !== 'production') return res.json({ ok: true, devResetUrl: link });
  }
  res.json({ ok: true });
}));

// ---- password reset: consume ----
router.post('/password/reset', ah(async (req, res) => {
  const data = parse(res, schemas.passwordReset, req.body);
  if (!data) return;
  const row = consumeEmailToken(data.token, 'reset');
  if (!row) return res.status(400).json({ ok: false, error: 'This link is invalid or has expired.' });
  await setPassword(row.user_id, data.password);
  // Invalidate all sessions for this user (forces re-login everywhere).
  const sessions = db.prepare('SELECT sid, sess FROM sessions').all();
  for (const s of sessions) {
    try { if (JSON.parse(s.sess)?.user?.id === row.user_id) db.prepare('DELETE FROM sessions WHERE sid = ?').run(s.sid); } catch {}
  }
  res.json({ ok: true });
}));

export default router;
export { seed };
