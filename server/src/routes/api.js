// Clean REST aliases for the API surface documented in API.md.
// These mount the SAME handlers as /api/shop, /api/account and /api/admin
// under the conventional paths (/api/products, /api/cart, /api/orders, …)
// so external clients and the documented spec work without duplicating logic.
import { Router } from 'express';
import { db } from '../db.js';
import { CATALOG } from '../catalog.js';
import { schemas, parse } from '../validate.js';
import { ah, requireAuth, requireAdmin } from '../middleware.js';

const router = Router();
const me = (req) => req.session?.user?.id || req.user?.id;

// ---- products (public read, admin write) ----
const catalogProducts = () => {
  const ov = db.prepare('SELECT product_id, data FROM product_overrides').all();
  const overrides = Object.fromEntries(ov.map((r) => [r.product_id, JSON.parse(r.data)]));
  const products = Object.entries(CATALOG).map(([id, c]) => ({ id, ...c, ...(overrides[id] || {}) }));
  for (const [id, patch] of Object.entries(overrides)) if (!CATALOG[id]) products.push({ id, ...patch });
  return products.filter((p) => !p.archived);
};
router.get('/products', (req, res) => res.json({ ok: true, products: catalogProducts() }));
router.get('/products/:id', (req, res) => {
  const p = catalogProducts().find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'Watch not found.' });
  res.json({ ok: true, product: p });
});
router.post('/products', requireAdmin, ah(async (req, res) => {
  const data = parse(res, schemas.productOverride, req.body);
  if (!data) return;
  const id = 'custom-' + String(data.name || 'watch').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data')
    .run(id, JSON.stringify(data));
  res.json({ ok: true, id });
}));
router.put('/products/:id', requireAdmin, ah(async (req, res) => {
  const data = parse(res, schemas.productOverride, req.body);
  if (!data) return;
  const id = req.params.id;
  if (!CATALOG[id] && !id.startsWith('custom-')) return res.status(404).json({ ok: false, error: 'Unknown product.' });
  const row = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(id);
  const merged = { ...(row ? JSON.parse(row.data) : {}), ...data };
  db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data')
    .run(id, JSON.stringify(merged));
  res.json({ ok: true });
}));
router.delete('/products/:id', requireAdmin, (req, res) => {
  const id = req.params.id;
  if (!CATALOG[id] && !id.startsWith('custom-')) return res.status(404).json({ ok: false, error: 'Unknown product.' });
  const row = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?').get(id);
  const merged = { ...(row ? JSON.parse(row.data) : {}), archived: true };
  db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data')
    .run(id, JSON.stringify(merged));
  res.json({ ok: true });
});

// ---- cart ----
router.get('/cart', requireAuth, (req, res) => {
  const row = db.prepare('SELECT items FROM carts WHERE user_id = ?').get(me(req));
  res.json({ ok: true, items: row ? JSON.parse(row.items) : [] });
});
router.post('/cart', requireAuth, ah(async (req, res) => {
  const data = parse(res, schemas.cart, req.body);
  if (!data) return;
  db.prepare('INSERT OR REPLACE INTO carts (user_id, items) VALUES (?, ?)').run(me(req), JSON.stringify(data.items));
  res.json({ ok: true });
}));

// ---- wishlist ----
router.post('/wishlist', requireAuth, ah(async (req, res) => {
  const data = parse(res, schemas.wishlist, req.body);
  if (!data) return;
  db.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)').run(me(req), data.product_id);
  res.json({ ok: true });
}));
router.get('/wishlist', requireAuth, (req, res) => {
  res.json({ ok: true, wishlist: db.prepare('SELECT product_id FROM wishlist WHERE user_id = ?').all(me(req)).map((r) => r.product_id) });
});

// ---- orders ----
// POST /api/orders → canonical /api/account/orders (307 preserves method + body).
// Price/stock/coupon validation lives in exactly one place.
router.post('/orders', requireAuth, (req, res) => res.redirect(307, '/api/account/orders'));
router.get('/orders/my-orders', requireAuth, (req, res) => {
  const orders = db.prepare(`SELECT id, email, name, phone, address, items, sub, disc, tax, ship, grand, coupon, pay, delivery, status, txn_id, created_at
    FROM orders WHERE user_id = ? ORDER BY created_at DESC`).all(me(req))
    .map((o) => ({ ...o, items: JSON.parse(o.items), date: o.created_at }));
  res.json({ ok: true, orders });
});

// ---- payments ----
router.post('/payments/create-order', requireAuth, ah(async (req, res) => {
  const { order_id } = req.body || {};
  if (typeof order_id !== 'string' || !order_id.trim()) return res.status(400).json({ ok: false, error: 'Order ID is required.' });
  res.redirect(307, `/api/account/orders/${encodeURIComponent(order_id)}/pay`);
}));

// ---- reviews ----
// POST /api/reviews → canonical /api/shop/reviews (307 preserves method + body).
// Verified-purchase check + dedup live in exactly one place.
router.post('/reviews', requireAuth, (req, res) => res.redirect(307, '/api/shop/reviews'));

// ---- admin dashboard ----
router.get('/admin/dashboard', requireAdmin, (req, res) => {
  const rev = db.prepare("SELECT COALESCE(SUM(grand),0) AS v FROM orders WHERE status != 'Cancelled'").get().v;
  const orders = db.prepare('SELECT COUNT(*) AS v FROM orders').get().v;
  const pending = db.prepare("SELECT COUNT(*) AS v FROM orders WHERE status = 'Pending'").get().v;
  const customers = db.prepare("SELECT COUNT(*) AS v FROM users WHERE role = 'customer'").get().v;
  res.json({ ok: true, stats: { revenue: rev, orders, pending, customers, avgOrder: orders ? Math.round(rev / orders) : 0 } });
});

export default router;
