// Public shop endpoints: catalogue overrides, coupon lookup,
// newsletter signup, contact messages.
import { Router } from 'express';
import { db, uid, SETTING_DEFAULTS } from '../db.js';
import { CATALOG } from '../catalog.js';
import { schemas, parse } from '../validate.js';
import { ah, requireAuth } from '../middleware.js';
import { sendMail } from '../mail.js';

const router = Router();

// Effective catalogue: seed + admin overrides (prices validated server-side).
router.get('/catalog', (req, res) => {
  const ov = db.prepare('SELECT product_id, data FROM product_overrides').all();
  const overrides = Object.fromEntries(ov.map(r => [r.product_id, JSON.parse(r.data)]));
  const products = Object.entries(CATALOG).map(([id, c]) => ({ id, ...c, ...(overrides[id] || {}) }))
    .filter(p => !p.archived);
  for (const [id, product] of Object.entries(overrides)) {
    if (id.startsWith('custom-') && !product.archived && !products.some(p => p.id === id)) products.push({ id, ...product });
  }
  res.json({ ok: true, products, overrides });
});

// Validate a coupon code (used live at checkout).
router.post('/coupons/validate', ah(async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const sub = Number(req.body?.subtotal || 0);
  const c = db.prepare('SELECT * FROM coupons WHERE code = ?').get(code);
  if (!c) return res.status(400).json({ ok: false, error: 'This discount code is not valid.' });
  if (c.expires_at && new Date(c.expires_at).getTime() <= Date.now()) return res.status(400).json({ ok: false, error: 'This offer has expired.' });
  if (sub < c.min) return res.status(400).json({ ok: false, error: `Requires a minimum order of ₹${c.min.toLocaleString('en-IN')}.` });
  if (c.brand) {
    const ids = Array.isArray(req.body?.product_ids) ? req.body.product_ids.slice(0, 50) : [];
    const overrides = Object.fromEntries(db.prepare('SELECT product_id,data FROM product_overrides').all().map(r=>[r.product_id,JSON.parse(r.data)]));
    const eligible = ids.some(id => String(overrides[id]?.brand || (CATALOG[id] ? 'HORLOGE' : '')).toLowerCase() === c.brand.toLowerCase());
    if (!eligible) return res.status(400).json({ ok: false, error: `This offer applies to ${c.brand} watches only.` });
  }
  res.json({ ok: true, coupon: { code: c.code, type: c.type, value: c.value, min: c.min, description: c.description, brand:c.brand||'', campaign:c.campaign||'', expires_at:c.expires_at||null } });
}));

router.post('/newsletter', ah(async (req, res) => {
  const data = parse(res, schemas.newsletter, req.body);
  if (!data) return;
  db.prepare('INSERT OR IGNORE INTO newsletter (email) VALUES (?)').run(data.email);
  res.json({ ok: true });
}));

// Back-in-stock notification request (public).
router.post('/notify', ah(async (req, res) => {
  const data = parse(res, schemas.notify, req.body);
  if (!data) return;
  const override = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(data.product_id);
  if (!CATALOG[data.product_id] && (!data.product_id.startsWith('custom-') || !override || JSON.parse(override.data).archived))
    return res.status(404).json({ ok: false, error: 'Unknown product.' });
  db.prepare('INSERT OR IGNORE INTO notify (id, product_id, email) VALUES (?, ?, ?)')
    .run(uid(), data.product_id, data.email);
  res.status(201).json({ ok: true });
}));

router.post('/price-alert', ah(async (req, res) => {
  const data = parse(res, schemas.priceAlert, req.body);
  if (!data) return;
  const row = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(data.product_id);
  const product = CATALOG[data.product_id] || (data.product_id.startsWith('custom-') && row ? JSON.parse(row.data) : null);
  if (!product || product.archived) return res.status(404).json({ ok: false, error: 'Watch not found.' });
  db.prepare('INSERT OR IGNORE INTO price_alerts (id, product_id, email) VALUES (?, ?, ?)').run(uid(), data.product_id, data.email);
  res.status(201).json({ ok: true });
}));

// Public coupon list (offers page).
router.get('/coupons', (req, res) => {
  const coupons = db.prepare("SELECT code, type, value, min, description, expires_at, brand, campaign FROM coupons WHERE expires_at IS NULL OR datetime(expires_at) > datetime('now') ORDER BY code").all();
  res.json({ ok: true, coupons });
});

router.post('/contact', ah(async (req, res) => {
  const data = parse(res, schemas.contact, req.body);
  if (!data) return;
  db.prepare('INSERT INTO messages (id, name, email, topic, message) VALUES (?, ?, ?, ?, ?)')
    .run(uid(), data.name, data.email, data.topic, data.message);
  res.json({ ok: true });
}));

// Private boutique viewing requests (online-to-offline appointments).
router.post('/appointments', ah(async (req, res) => {
  const data = parse(res, schemas.appointment, req.body);
  if (!data) return;
  const id = 'APT-' + uid().slice(0, 8).toUpperCase();
  db.prepare(`INSERT INTO appointments (id, name, email, phone, store, date, time, purpose, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, data.name, data.email, data.phone, data.store, data.date, data.time, data.purpose, data.notes);
  res.status(201).json({ ok: true, appointment_id: id });
}));

router.get('/stores', (req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'stores'").get();
  let stores = [];
  try { stores = JSON.parse(row?.value || '[]'); } catch {}
  res.json({ ok: true, stores: Array.isArray(stores) ? stores : [] });
});

router.get('/price-history/:productId', (req, res) => {
  if (!CATALOG[req.params.productId]) return res.status(404).json({ ok: false, error: 'Unknown product.' });
  const history = db.prepare(`SELECT price, mrp, created_at FROM catalog_price_history
    WHERE product_id = ? ORDER BY created_at ASC, id ASC LIMIT 100`).all(req.params.productId);
  res.json({ ok: true, history });
});

// ---- store settings (public, read-only) ----
router.get('/settings', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in settings) settings[r.key] = r.value;
  res.json({ ok: true, settings });
});

// ---- reviews (public read; verified-buyer write) ----
// Approved reviews for a product, newest first.
// Recent approved reviews across the boutique (homepage).
router.get('/reviews/recent', (req, res) => {
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 6));
  const rows = db.prepare(`
    SELECT r.id, r.product_id, r.rating, r.title, r.body, r.created_at, u.name
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.status = 'approved'
    ORDER BY r.created_at DESC LIMIT ?`).all(limit)
    .map(r => ({ ...r, product_name: CATALOG[r.product_id]?.name || r.product_id }));
  res.json({ ok: true, reviews: rows });
});

// Units sold per product in the last 7 days (powers "X bought this week" — real data only).
router.get('/bought-week', (req, res) => {
  const rows = db.prepare(`
    SELECT items FROM orders
    WHERE status != 'Cancelled' AND created_at >= datetime('now', '-7 days')`).all();
  const counts = {};
  for (const r of rows) {
    try {
      for (const it of JSON.parse(r.items)) {
        counts[it.id] = (counts[it.id] || 0) + (it.qty || 1);
      }
    } catch {}
  }
  res.json({ ok: true, counts });
});

router.get('/reviews/:productId', (req, res) => {
  const rows = db.prepare(`SELECT r.id, r.rating, r.title, r.body, r.images, r.helpful, r.created_at, u.name
                           FROM reviews r JOIN users u ON u.id = r.user_id
                           WHERE r.product_id = ? AND r.status = 'approved'
                           ORDER BY r.helpful DESC, r.created_at DESC`).all(req.params.productId)
    .map(r => ({ ...r, images: JSON.parse(r.images || '[]') }));
  const count = rows.length;
  const avg = count ? Number((rows.reduce((s, r) => s + r.rating, 0) / count).toFixed(1)) : 0;
  res.json({ ok: true, reviews: rows, avg, count });
});

router.get('/reviews/:productId/mine', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, product_id, rating, title, body, images, status, created_at FROM reviews WHERE product_id = ? AND user_id = ?')
    .get(req.params.productId, req.session.user.id);
  res.json({ ok: true, review: row ? { ...row, images: JSON.parse(row.images || '[]') } : null });
});

// Helpful vote (one per user, toggle).
router.post('/reviews/:id/vote', requireAuth, ah(async (req, res) => {
  const r = db.prepare("SELECT id FROM reviews WHERE id = ? AND status = 'approved'").get(req.params.id);
  if (!r) return res.status(404).json({ ok: false, error: 'Review not found.' });
  const email = req.session.user.email;
  const has = db.prepare('SELECT 1 FROM review_votes WHERE review_id = ? AND user_email = ?').get(r.id, email);
  if (has) {
    db.prepare('DELETE FROM review_votes WHERE review_id = ? AND user_email = ?').run(r.id, email);
    db.prepare('UPDATE reviews SET helpful = MAX(0, helpful - 1) WHERE id = ?').run(r.id);
  } else {
    db.prepare('INSERT INTO review_votes (review_id, user_email) VALUES (?, ?)').run(r.id, email);
    db.prepare('UPDATE reviews SET helpful = helpful + 1 WHERE id = ?').run(r.id);
  }
  const n = db.prepare('SELECT helpful FROM reviews WHERE id = ?').get(r.id).helpful;
  res.json({ ok: true, helpful: n, voted: !has });
}));

// Submit (or re-submit) a review. Only verified buyers may review, and an
// edit sends the review back through moderation.
router.post('/reviews', requireAuth, ah(async (req, res) => {
  const data = parse(res, schemas.review, req.body);
  if (!data) return;
  const user = req.session.user;

  // Verified purchase check: the buyer's orders (by user or email) must
  // contain this product id in the line-item JSON.
  const esc = s => s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  const bought = db.prepare(`SELECT 1 FROM orders
                             WHERE (user_id = ? OR email = ?) AND status != 'Cancelled'
                               AND items LIKE '%"id":"' || ? || '"%' ESCAPE '\\' LIMIT 1`)
    .get(user.id, user.email, esc(data.product_id));
  if (!bought) {
    return res.status(403).json({ ok: false, error: 'Only verified buyers can review this timepiece.' });
  }

  const existing = db.prepare('SELECT id FROM reviews WHERE user_id = ? AND product_id = ?').get(user.id, data.product_id);
  const imgs = JSON.stringify((data.images || []).filter(u => typeof u === 'string' && u.startsWith('/assets/uploads/')).slice(0, 4));
  db.prepare(`INSERT INTO reviews (id, user_id, product_id, rating, title, body, comment, images, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
              ON CONFLICT(user_id, product_id) DO UPDATE SET
                rating = excluded.rating, title = excluded.title, body = excluded.body,
                comment = excluded.comment, images = excluded.images, status = 'pending', created_at = datetime('now')`)
    .run(existing?.id || uid(), user.id, data.product_id, data.rating, data.title, data.body, data.body, imgs);
  res.status(existing ? 200 : 201).json({ ok: true, status: 'pending' });
}));

router.delete('/reviews/:id', requireAuth, ah(async (req, res) => {
  const result = db.prepare('DELETE FROM reviews WHERE id = ? AND user_id = ?').run(req.params.id, req.session.user.id);
  if (!result.changes) return res.status(404).json({ ok: false, error: 'Your review was not found.' });
  res.json({ ok: true });
}));

// ---- payment webhooks ----
// Razorpay webhook receiver. Verify the HMAC-SHA256 signature against
// RAZORPAY_WEBHOOK_SECRET, then reconcile the order's transaction id.
// Until live keys are configured this endpoint 503s honestly instead of
// pretending to verify payments. Never trust a payment-success claim that
// comes only from the browser — only a signed gateway webhook (or a
// server-to-server capture call) may mark an order paid.
router.post('/webhooks/razorpay', ah(async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ ok: false, error: 'Payment webhooks not configured.' });
  const { createHmac, timingSafeEqual } = await import('node:crypto');
  const sig = req.get('x-razorpay-signature') || '';
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || ''));
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b))
    return res.status(401).json({ ok: false, error: 'Invalid signature.' });
  let body = {};
  try { body = JSON.parse(raw.toString('utf8')); } catch(e){}
  const payId = body?.payload?.payment?.entity?.id;
  const orderRef = body?.payload?.payment?.entity?.notes?.horloge_order;
  if (payId && orderRef) {
    db.prepare('UPDATE orders SET txn_id = ? WHERE id = ?').run(payId, orderRef);
  }
  res.json({ ok: true });
}));

export default router;
