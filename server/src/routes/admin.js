// Admin API — RBAC: managers handle day-to-day ops; settings stay admin-only.
// The frontend gate is cosmetic; this middleware is the real enforcement.
import { Router } from 'express';
import { db, uid, findUserByEmail, audit } from '../db.js';
import { CATALOG } from '../catalog.js';
import { schemas, parse } from '../validate.js';
import { ah, requireAdmin, requireRole } from '../middleware.js';
import { sendMail } from '../mail.js';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const router = Router();
router.use(requireRole('manager'));

// ---- dashboard stats ----
router.get('/stats', (req, res) => {
  const rev = db.prepare("SELECT COALESCE(SUM(grand),0) AS v FROM orders WHERE status != 'Cancelled'").get().v;
  const orders = db.prepare('SELECT COUNT(*) AS v FROM orders').get().v;
  const pending = db.prepare("SELECT COUNT(*) AS v FROM orders WHERE status = 'Confirmed'").get().v;
  const customers = db.prepare("SELECT COUNT(*) AS v FROM users WHERE role = 'customer'").get().v;
  const byColl = db.prepare(`
    SELECT o.items FROM orders o WHERE o.status != 'Cancelled'`).all();
  const revByColl = {};
  for (const r of byColl) {
    for (const i of JSON.parse(r.items)) {
      const c = CATALOG[i.id]?.coll || 'other';
      revByColl[c] = (revByColl[c] || 0) + i.price * i.qty;
    }
  }
  const ov = db.prepare('SELECT product_id, data FROM product_overrides').all();
  const overrides = Object.fromEntries(ov.map(x => [x.product_id, JSON.parse(x.data)]));
  const lowStock = Object.entries(CATALOG)
    .map(([id, c]) => ({ id, ...c, stock: overrides[id]?.stock ?? c.stock }))
    .filter(p => p.stock <= 5 && !overrides[p.id]?.archived);
  res.json({ ok: true, stats: { revenue: rev, orders, pending, customers,
    avgOrder: orders ? Math.round(rev / orders) : 0 }, revByColl, lowStock });
});

// ---- products (seed catalogue + admin overrides + custom products) ----
router.get('/products', (req, res) => {
  const ov = db.prepare('SELECT product_id, data FROM product_overrides').all();
  const overrides = Object.fromEntries(ov.map(r => [r.product_id, JSON.parse(r.data)]));
  const products = Object.entries(CATALOG).map(([id, c]) => ({ id, ...c, ...(overrides[id] || {}) }));
  // Custom products exist only as overrides (created in the admin panel).
  for (const [id, patch] of Object.entries(overrides)) {
    if (!CATALOG[id]) products.push({ id, ...patch });
  }
  res.json({ ok: true, products });
});

router.put('/products/:id', ah(async (req, res) => {
  const data = parse(res, schemas.productOverride, req.body);
  if (!data) return;
  const id = req.params.id;
  if (!CATALOG[id] && !id.startsWith('custom-')) {
    return res.status(404).json({ ok: false, error: 'Unknown product.' });
  }
  if (id.startsWith('custom-') && !data.sku?.trim()) {
    return res.status(400).json({ ok: false, error: 'SKU is required for new products.' });
  }
  if (data.sku) {
    const duplicate = db.prepare('SELECT product_id, data FROM product_overrides WHERE product_id != ?').all(id)
      .some(row => (JSON.parse(row.data).sku || '').toLowerCase() === data.sku.toLowerCase());
    if (duplicate) return res.status(409).json({ ok: false, error: 'That SKU is already assigned to another product.' });
  }
  // SECURITY (2026-11-03 audit): validate staff-supplied image URLs against
  // an allowlist — prevents stored XSS via attribute breakout in src="...".
  const IMG_URL_RE = /^(https:\/\/images\.unsplash\.com\/|\/assets\/uploads\/)[A-Za-z0-9._\/:?=&%+\-]*$/;
  for (const k of ['img', 'img2']) {
    if (data[k] !== undefined && data[k] !== '' && !IMG_URL_RE.test(String(data[k]).trim())) {
      return res.status(400).json({ ok: false, error: `Invalid image URL for ${k}.` });
    }
  }
  if (data.imageGallery !== undefined && data.imageGallery.some(url => !IMG_URL_RE.test(url))) {
    return res.status(400).json({ ok: false, error: 'Gallery images must use an approved product image URL.' });
  }
  const row = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(id);
  const previousData = row ? JSON.parse(row.data) : {};
  const merged = { ...previousData, ...data };
  const base = CATALOG[id] || {};
  const previous = { price: row ? (JSON.parse(row.data).price ?? base.price) : base.price,
    mrp: row ? (JSON.parse(row.data).mrp ?? base.mrp) : base.mrp };
  db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data, updated_at = datetime(\'now\')')
    .run(id, JSON.stringify(merged));
  const currentPrice = merged.price ?? base.price ?? 0;
  if (currentPrice < previous.price) {
    const alerts = db.prepare('SELECT id,email FROM price_alerts WHERE product_id = ?').all(id);
    for (const alert of alerts) {
      sendMail({to:alert.email,subject:`Price drop: ${merged.name||base.name||id}`,
        body:`The price of ${merged.name||base.name||id} has dropped to ₹${currentPrice.toLocaleString('en-IN')}. View the watch at /product.html?id=${encodeURIComponent(id)}`});
      const user = findUserByEmail(alert.email);
      if (user) db.prepare('INSERT INTO notifications (id,user_id,type,message) VALUES (?,?,?,?)')
        .run(uid(),user.id,'Price drop',`${merged.name||base.name||id} is now ₹${currentPrice.toLocaleString('en-IN')}.`);
    }
    db.prepare('DELETE FROM price_alerts WHERE product_id = ?').run(id);
  }
  const wasOut = (previousData.stock ?? base.stock ?? 0) <= 0;
  const nowAvailable = (merged.stock ?? base.stock ?? 0) > 0;
  if (wasOut && nowAvailable) {
    const waiters = db.prepare('SELECT id,email FROM notify WHERE product_id = ?').all(id);
    for (const waiter of waiters) sendMail({to:waiter.email,subject:`Back in stock: ${merged.name||base.name||id}`,
      body:`${merged.name||base.name||id} is back in stock. Visit /product.html?id=${encodeURIComponent(id)} to view it.`});
    db.prepare('DELETE FROM notify WHERE product_id = ?').run(id);
  }
  if (data.price !== undefined || data.mrp !== undefined) {
    const current = { price: merged.price ?? base.price ?? 0, mrp: merged.mrp ?? base.mrp ?? 0 };
    if (current.price !== previous.price || current.mrp !== previous.mrp) {
      db.prepare('INSERT INTO catalog_price_history (product_id, price, mrp) VALUES (?, ?, ?)')
        .run(id, current.price, current.mrp);
    }
  }
  audit(req, 'product.save', id, data.name || '');
  res.json({ ok: true });
}));

// Seed catalogue entries are archived (the source catalogue is immutable);
// custom products are removed from the database after their id is validated.
router.delete('/products/:id', ah(async (req, res) => {
  const id = String(req.params.id || '');
  if (CATALOG[id]) {
    const row = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(id);
    const merged = { ...(row ? JSON.parse(row.data) : {}), archived: true };
    db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data, updated_at = datetime(\'now\')')
      .run(id, JSON.stringify(merged));
  } else if (id.startsWith('custom-')) {
    const result = db.prepare('DELETE FROM product_overrides WHERE product_id = ?').run(id);
    if (!result.changes) return res.status(404).json({ ok: false, error: 'Product not found.' });
  } else {
    return res.status(404).json({ ok: false, error: 'Product not found.' });
  }
  audit(req, 'product.delete', id, '');
  res.json({ ok: true });
}));

// ---- orders ----
router.get('/orders', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all()
    .map(o => ({ ...o, items: JSON.parse(o.items), date: o.created_at }));
  res.json({ ok: true, orders });
});

router.put('/orders/:id/status', ah(async (req, res) => {
  const data = parse(res, schemas.status, req.body);
  if (!data) return;
  // SECURITY (2026-11-03 audit): enforce a state machine — terminal states
  // are immutable, and revive transitions (e.g. Cancelled -> Confirmed) are
  // rejected to prevent stock-minting cycles.
  const TRANSITIONS = {
    'Confirmed': ['Preparing', 'Packed', 'Cancelled'],
    'Preparing': ['Packed', 'Cancelled'],
    'Packed': ['Shipped', 'Cancelled'],
    'Shipped': ['Out for Delivery'],
    'Out for Delivery': ['Delivered'],
    'Delivered': ['Refunded'],
    'Cancelled': [],
    'Refunded': [],
  };
  const cur = db.prepare('SELECT status FROM orders WHERE id = ?').get(req.params.id);
  if (!cur) return res.status(404).json({ ok: false, error: 'Order not found.' });
  if (!TRANSITIONS[cur.status]?.includes(data.status)) {
    return res.status(409).json({ ok: false, error: `Cannot move order from ${cur.status} to ${data.status}.` });
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(data.status, req.params.id);
  audit(req, 'order.status', req.params.id, `${cur.status} -> ${data.status}`);
  res.json({ ok: true });
}));

// Shipment tracking for an order
router.put('/orders/:id/tracking', ah(async (req, res) => {
  const data = parse(res, schemas.tracking, req.body);
  if (!data) return;
  const r = db.prepare('UPDATE orders SET tracking_id = ?, courier = ? WHERE id = ?')
    .run(data.tracking_id || null, data.courier || null, req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'Order not found.' });
  audit(req, 'order.tracking', req.params.id, data.tracking_id || 'cleared');
  res.json({ ok: true });
}));

// ---- customers ----
router.get('/customers', (req, res) => {
  const users = db.prepare("SELECT id, name, email, role, email_verified, created_at FROM users WHERE role != 'admin' ORDER BY created_at DESC").all()
    .map(u => ({ ...u, email_verified: !!u.email_verified }));
  const counts = db.prepare('SELECT email, COUNT(*) AS n FROM orders GROUP BY email').all();
  const byEmail = Object.fromEntries(counts.map(c => [c.email, c.n]));
  res.json({ ok: true, customers: users.map(u => ({ ...u, orders: byEmail[u.email] || 0 })) });
});

// ---- catalogue taxonomy (compatible with the archive admin console) ----
const slugify = value => String(value || '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
function taxonomyInput(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
  const slug = slugify(name);
  if (!name || !slug) { res.status(400).json({ ok: false, error: 'A valid name is required.' }); return null; }
  return { name, description, slug };
}
router.get('/categories', (req, res) => {
  res.json({ ok: true, categories: db.prepare('SELECT id, name, slug, parent_id, description FROM categories ORDER BY name').all() });
});
router.post('/categories', (req, res) => {
  const data = taxonomyInput(req, res); if (!data) return;
  if (db.prepare('SELECT 1 FROM categories WHERE slug = ?').get(data.slug))
    return res.status(409).json({ ok: false, error: 'A category with this name already exists.' });
  const id = uid();
  db.prepare('INSERT INTO categories (id, name, slug, description) VALUES (?, ?, ?, ?)')
    .run(id, data.name, data.slug, data.description);
  audit(req, 'category.create', id, data.name);
  res.status(201).json({ ok: true, id });
});
router.put('/categories/:id', (req, res) => {
  const data = taxonomyInput(req, res); if (!data) return;
  const current = db.prepare('SELECT id FROM categories WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ ok: false, error: 'Category not found.' });
  if (db.prepare('SELECT 1 FROM categories WHERE slug = ? AND id != ?').get(data.slug, current.id))
    return res.status(409).json({ ok: false, error: 'A category with this name already exists.' });
  db.prepare('UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?')
    .run(data.name, data.slug, data.description, current.id);
  audit(req, 'category.update', current.id, data.name);
  res.json({ ok: true });
});
router.delete('/categories/:id', (req, res) => {
  const result = db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ ok: false, error: 'Category not found.' });
  audit(req, 'category.delete', req.params.id);
  res.json({ ok: true });
});
router.get('/brands', (req, res) => {
  res.json({ ok: true, brands: db.prepare('SELECT id, name, slug, logo, description FROM brands ORDER BY name').all() });
});
router.post('/brands', (req, res) => {
  const data = taxonomyInput(req, res); if (!data) return;
  if (db.prepare('SELECT 1 FROM brands WHERE slug = ?').get(data.slug))
    return res.status(409).json({ ok: false, error: 'A brand with this name already exists.' });
  const id = uid();
  db.prepare('INSERT INTO brands (id, name, slug, description) VALUES (?, ?, ?, ?)')
    .run(id, data.name, data.slug, data.description);
  audit(req, 'brand.create', id, data.name);
  res.status(201).json({ ok: true, id });
});
router.put('/brands/:id', (req, res) => {
  const data = taxonomyInput(req, res); if (!data) return;
  const current = db.prepare('SELECT id FROM brands WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ ok: false, error: 'Brand not found.' });
  if (db.prepare('SELECT 1 FROM brands WHERE slug = ? AND id != ?').get(data.slug, current.id))
    return res.status(409).json({ ok: false, error: 'A brand with this name already exists.' });
  db.prepare('UPDATE brands SET name = ?, slug = ?, description = ? WHERE id = ?')
    .run(data.name, data.slug, data.description, current.id);
  audit(req, 'brand.update', current.id, data.name);
  res.json({ ok: true });
});
router.delete('/brands/:id', (req, res) => {
  const result = db.prepare('DELETE FROM brands WHERE id = ?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ ok: false, error: 'Brand not found.' });
  audit(req, 'brand.delete', req.params.id);
  res.json({ ok: true });
});

// ---- stock and payment ledgers for the expanded admin console ----
router.get('/stock-movements', (req, res) => {
  const rows = db.prepare(`SELECT sm.id, sm.variant_id, pv.product_id, sm."change", sm.reason, sm.created_at
    FROM stock_movements sm LEFT JOIN product_variants pv ON pv.id = sm.variant_id
    ORDER BY sm.created_at DESC LIMIT 200`).all();
  res.json({ ok: true, movements: rows });
});
router.get('/payments', (req, res) => {
  const rows = db.prepare(`SELECT p.*, o.email AS customer_email FROM payments p
    LEFT JOIN orders o ON o.id = p.order_id ORDER BY p.created_at DESC LIMIT 200`).all();
  res.json({ ok: true, payments: rows });
});

// ---- coupons ----
router.get('/coupons', (req, res) => {
  res.json({ ok: true, coupons: db.prepare('SELECT code, type, value, min, description, expires_at, brand, campaign FROM coupons').all() });
});
router.post('/coupons', ah(async (req, res) => {
  const data = parse(res, schemas.coupon, req.body);
  if (!data) return;
  data.code = data.code.toUpperCase();
  try {
    db.prepare('INSERT INTO coupons (code, type, value, discount_type, discount_value, min, description, expires_at, brand, campaign) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(data.code, data.type, data.value, data.type, data.value, data.min, data.description, data.expires_at||null, data.brand, data.campaign);
  } catch {
    return res.status(409).json({ ok: false, error: 'That code already exists.' });
  }
  res.status(201).json({ ok: true });
}));
router.delete('/coupons/:code', (req, res) => {
  db.prepare('DELETE FROM coupons WHERE code = ?').run(req.params.code.toUpperCase());
  res.json({ ok: true });
});

// ---- reviews (moderation) ----
router.get('/reviews', (req, res) => {
  const rows = db.prepare(`SELECT r.id, r.product_id, r.rating, r.title, r.body, r.status, r.created_at, u.email AS user_email
                           FROM reviews r JOIN users u ON u.id = r.user_id
                           ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC`).all();
  res.json({ ok: true, reviews: rows.map(r => ({
    id: r.id, product_id: r.product_id,
    product_name: CATALOG[r.product_id]?.name || r.product_id,
    user_email: r.user_email, rating: r.rating, title: r.title,
    body: r.body, status: r.status, created_at: r.created_at,
  })) });
});
router.put('/reviews/:id', ah(async (req, res) => {
  const data = parse(res, schemas.reviewStatus, req.body);
  if (!data) return;
  const r = db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(data.status, req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'Review not found.' });
  res.json({ ok: true });
}));
router.delete('/reviews/:id', (req, res) => {
  const r = db.prepare('DELETE FROM reviews WHERE id = ?').run(req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'Review not found.' });
  res.json({ ok: true });
});

// ---- store settings ----
router.get('/settings', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  res.json({ ok: true, settings: Object.fromEntries(rows.map(r => [r.key, r.value])) });
});
const SETTING_KEYS = ['announcement_enabled', 'announcement_text', 'announcement_link',
                      'announcement_ends_at',
                      'tax_rate', 'store_name', 'support_email', 'support_phone', 'stores'];
router.put('/settings', requireAdmin, ah(async (req, res) => {
  const data = parse(res, schemas.setting, req.body);
  if (!data) return;
  if (!SETTING_KEYS.includes(data.key)) {
    return res.status(400).json({ ok: false, error: 'Unknown setting.' });
  }
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .run(data.key, data.value);
  audit(req, 'setting.update', data.key, data.value.slice(0, 120));
  res.json({ ok: true });
}));

// ---- back-in-stock requests ----
router.get('/notify', (req, res) => {
  const rows = db.prepare('SELECT id, product_id, email, created_at FROM notify ORDER BY created_at DESC').all()
    .map(r => ({ ...r, product_name: CATALOG[r.product_id]?.name || r.product_id }));
  res.json({ ok: true, requests: rows });
});
router.delete('/notify/:id', (req, res) => {
  db.prepare('DELETE FROM notify WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---- messages & newsletter (read-only for admin) ----
router.get('/messages', (req, res) => {
  res.json({ ok: true, messages: db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 100').all() });
});
router.get('/newsletter', (req, res) => {
  res.json({ ok: true, subscribers: db.prepare('SELECT email, created_at FROM newsletter ORDER BY created_at DESC').all() });
});

// ---- image uploads (product photography) ----
import { handleUpload } from '../upload.js';
router.post('/upload', (req, res) => {
  handleUpload(req, res, (url, sizeKB) => audit(req, 'upload', url, sizeKB + ' KB'));
});

// ---- sales reports ----
router.get('/reports', (req, res) => {
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
  const byDay = db.prepare(`SELECT date(created_at) AS d, COUNT(*) AS orders, COALESCE(SUM(grand),0) AS revenue
    FROM orders WHERE status NOT IN ('Cancelled','Refunded') AND created_at >= date('now', '-' || ? || ' days')
    GROUP BY d ORDER BY d`).all(days);
  const rows = db.prepare(`SELECT items FROM orders WHERE status NOT IN ('Cancelled','Refunded')`).all();
  const byProduct = {};
  for (const r of rows) {
    for (const it of JSON.parse(r.items)) {
      const e = byProduct[it.id] || (byProduct[it.id] = { id: it.id, name: it.name, qty: 0, revenue: 0 });
      e.qty += it.qty; e.revenue += it.qty * it.price;
    }
  }
  const top = Object.values(byProduct).sort((a, b) => b.revenue - a.revenue).slice(0, 10)
    .map(e => ({ ...e, name: CATALOG[e.id]?.name || e.name }));
  const total = byDay.reduce((s, d) => ({ orders: s.orders + d.orders, revenue: s.revenue + d.revenue }), { orders: 0, revenue: 0 });
  res.json({ ok: true, days, byDay, topProducts: top, total });
});

// ---- audit log ----
router.get('/audit', (req, res) => {
  const limit = Math.min(200, Math.max(20, Number(req.query.limit) || 100));
  const logs = db.prepare('SELECT actor_email, action, target, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?').all(limit);
  res.json({ ok: true, logs });
});

// ---- staff roles (admin only) ----
router.put('/users/:id/role', requireAdmin, ah(async (req, res) => {
  const data = parse(res, schemas.userRole, req.body);
  if (!data) return;
  if (req.params.id === req.session.user.id)
    return res.status(400).json({ ok: false, error: 'You cannot change your own role.' });
  const r = db.prepare("UPDATE users SET role = ? WHERE id = ? AND role != 'admin'").run(data.role, req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'User not found, or is an administrator.' });
  // SECURITY (2026-11-03 audit): invalidate the target's sessions so a
  // demoted user cannot keep using a stale elevated session.
  const sessions = db.prepare('SELECT sid, sess FROM sessions').all();
  for (const s of sessions) {
    try { if (JSON.parse(s.sess)?.user?.id === req.params.id) db.prepare('DELETE FROM sessions WHERE sid = ?').run(s.sid); } catch {}
  }
  audit(req, 'user.role', req.params.id, data.role);
  res.json({ ok: true });
}));

// ---- dev outbox (development only) ----
router.get('/outbox', (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ ok: false, error: 'Not found.' });
  res.json({ ok: true, outbox: db.prepare('SELECT * FROM outbox ORDER BY created_at DESC LIMIT 50').all() });
});

router.get('/appointments', (req, res) => {
  const rows = db.prepare('SELECT * FROM appointments ORDER BY date DESC, created_at DESC LIMIT 200').all();
  res.json({ ok: true, appointments: rows });
});
router.put('/appointments/:id', ah(async (req, res) => {
  const status = String(req.body?.status || '');
  if (!['requested', 'confirmed', 'completed', 'cancelled'].includes(status))
    return res.status(400).json({ ok: false, error: 'Invalid appointment status.' });
  const result = db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, req.params.id);
  if (!result.changes) return res.status(404).json({ ok: false, error: 'Appointment not found.' });
  audit(req, 'appointment.status', req.params.id, status);
  res.json({ ok: true });
}));

// ---- returns management ----
router.get('/returns', (req, res) => {
  const rows = db.prepare('SELECT * FROM returns ORDER BY created_at DESC LIMIT 200').all();
  res.json({ ok: true, returns: rows.map(r => ({ ...r, items: JSON.parse(r.items) })) });
});
router.put('/returns/:id', ah(async (req, res) => {
  const data = parse(res, schemas.returnStatus, req.body);
  if (!data) return;
  const r = db.prepare('SELECT id, order_id, items, status FROM returns WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ ok: false, error: 'Return not found.' });
  // SECURITY (2026-11-03 audit): guard the state transition — stock must be
  // restored exactly once, on the valid transition into Refunded.
  const validFrom = ['Requested', 'Approved', 'Received'];
  if (data.status === 'Refunded' && !validFrom.includes(r.status)) {
    return res.status(409).json({ ok: false, error: `Return is already ${r.status}; stock was already restored.` });
  }
  db.prepare("UPDATE returns SET status = ?, updated_at = datetime('now') WHERE id = ?").run(data.status, r.id);
  audit(req, 'return.moderate', r.id, data.status);
  // approved → refunded: restore stock, mark order Refunded (full return assumed)
  if (data.status === 'Refunded') {
    db.prepare("UPDATE orders SET status = 'Refunded' WHERE id = ?").run(r.order_id);
    const getOv = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?');
    const setOv = db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data');
    for (const it of JSON.parse(r.items)) {
      const row = getOv.get(it.id);
      const patch = row ? JSON.parse(row.data) : {};
      const cur = patch.stock ?? 0;
      setOv.run(it.id, JSON.stringify({ ...patch, stock: cur + it.qty }));
    }
  }
  res.json({ ok: true });
}));

export default router;
