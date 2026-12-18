// Signed-in customer resources: profile, addresses, wishlist, cart, orders.
// All routes require an authenticated session; users only ever touch
// their OWN rows (user_id comes from the session, never from the client).
import { Router } from 'express';
import { db, uid, findUserById, publicUser, verifyPassword } from '../db.js';
import { CATALOG, FREE_SHIP_THRESHOLD, EXPRESS_FEE } from '../catalog.js';
import { schemas, parse } from '../validate.js';
import { ah, requireAuth, requireVerified } from '../middleware.js';
import { handleUpload } from '../upload.js';
import { renderInvoice } from '../invoice.js';
import { razorpayEnabled, createRazorpayOrder, verifyPaymentSignature, recordPayment } from '../payments.js';
import { config } from '../config.js';

const router = Router();
router.use(requireAuth);
const me = req => req.session.user.id;

// Customer image upload (review photos).
router.post('/upload', (req, res) => handleUpload(req, res));

// ---- full state pull (used by the frontend to hydrate after login) ----
router.get('/state', ah(async (req, res) => {
  const id = me(req);
  const user = publicUser(findUserById(id));
  const addresses = db.prepare('SELECT id, name, phone, addr, city, pin, state FROM addresses WHERE user_id = ? ORDER BY created_at').all(id);
  const wishlist = db.prepare('SELECT product_id FROM wishlist WHERE user_id = ?').all(id).map(r => r.product_id);
  const cartRow = db.prepare('SELECT items FROM carts WHERE user_id = ?').get(id);
  const orders = db.prepare(`SELECT id, email, name, phone, address, items, sub, disc, tax, ship, grand, coupon, pay, emi_months, emi_monthly, emi_total, delivery, status, txn_id, created_at
                             FROM orders WHERE user_id = ? ORDER BY created_at DESC`).all(id)
    .map(o => ({ ...o, items: JSON.parse(o.items), date: o.created_at }));
  const coupons = db.prepare('SELECT code, type, value, min, description AS desc, expires_at, brand, campaign FROM coupons').all();
  const overrides = Object.fromEntries(
    db.prepare('SELECT product_id, data FROM product_overrides').all().map(r => [r.product_id, JSON.parse(r.data)]));
  res.json({ ok: true, user, addresses, wishlist, cart: cartRow ? JSON.parse(cartRow.items) : [],
             orders, coupons, productOverrides: overrides });
}));

// ---- profile ----
router.put('/profile', ah(async (req, res) => {
  const data = parse(res, schemas.profile, req.body);
  if (!data) return;
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(data.name, me(req));
  res.json({ ok: true, user: publicUser(findUserById(me(req))) });
}));

// ---- delete account (19-point SaaS requirement #18) ----
// Requires password re-authentication. Anonymizes the user row (orders are
// kept for legal/tax records but detached from identity), deletes personal
// data, and revokes all sessions.
router.delete('/', ah(async (req, res) => {
  const pw = String(req.body?.password || '');
  if (!pw) return res.status(400).json({ ok: false, error: 'Please enter your password to confirm.' });
  const user = findUserById(me(req));
  if (!user || !(await verifyPassword(user, pw))) {
    return res.status(401).json({ ok: false, error: 'Password is incorrect.' });
  }
  const uid = me(req);
  const email = user.email;
  // Anonymize user row (keep id for FK integrity on orders).
  db.prepare("UPDATE users SET name = 'Deleted User', email = 'deleted-' || id || '@deleted.local', password_hash = '', role = 'customer', email_verified = 0 WHERE id = ?").run(uid);
  // Delete personal data.
  db.prepare('DELETE FROM addresses WHERE user_id = ?').run(uid);
  db.prepare('DELETE FROM wishlist WHERE user_id = ?').run(uid);
  db.prepare('DELETE FROM carts WHERE user_id = ?').run(uid);
  db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(uid);
  db.prepare('DELETE FROM notify WHERE email = ?').run(email);
  db.prepare('DELETE FROM newsletter WHERE email = ?').run(email);
  // Anonymize reviews (keep content, detach identity).
  db.prepare('UPDATE reviews SET user_id = ? WHERE user_id = ?').run('deleted', uid);
  // Revoke all sessions.
  const sessions = db.prepare('SELECT sid, sess FROM sessions').all();
  for (const s of sessions) {
    try { if (JSON.parse(s.sess)?.user?.id === uid) db.prepare('DELETE FROM sessions WHERE sid = ?').run(s.sid); } catch {}
  }
  req.session.destroy(() => {
    res.clearCookie('horloge.sid');
    res.json({ ok: true });
  });
}));

// ---- addresses ----
router.get('/addresses', (req, res) => {
  res.json({ ok: true, addresses: db.prepare(
    'SELECT id, name, phone, addr, city, pin, state FROM addresses WHERE user_id = ? ORDER BY created_at').all(me(req)) });
});
router.post('/addresses', ah(async (req, res) => {
  const data = parse(res, schemas.address, req.body);
  if (!data) return;
  const id = uid();
  db.prepare('INSERT INTO addresses (id, user_id, name, phone, addr, address, city, pin, pincode, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, me(req), data.name, data.phone, data.addr, data.addr, data.city, data.pin, data.pin, data.state);
  res.status(201).json({ ok: true, id });
}));
router.delete('/addresses/:id', (req, res) => {
  const r = db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(req.params.id, me(req));
  if (!r.changes) return res.status(404).json({ ok: false, error: 'Address not found.' });
  res.json({ ok: true });
});

// ---- wishlist ----
router.get('/wishlist', (req, res) => {
  res.json({ ok: true, wishlist: db.prepare('SELECT product_id FROM wishlist WHERE user_id = ?').all(me(req)).map(r => r.product_id) });
});
router.put('/wishlist', ah(async (req, res) => {
  const data = parse(res, schemas.wishlist, req.body);
  if (!data) return;
  db.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)').run(me(req), data.product_id);
  res.json({ ok: true });
}));
router.delete('/wishlist/:productId', (req, res) => {
  db.prepare('DELETE FROM wishlist WHERE user_id = ? AND product_id = ?').run(me(req), req.params.productId);
  res.json({ ok: true });
});

// ---- cart (persisted per user) ----
router.put('/cart', ah(async (req, res) => {
  const data = parse(res, schemas.cart, req.body);
  if (!data) return;
  db.prepare('INSERT OR REPLACE INTO carts (user_id, id, items) VALUES (?, ?, ?)')
    .run(me(req), me(req), JSON.stringify(data.items));
  res.json({ ok: true });
}));

// ---- orders ----
// Printable invoice rendered from the authenticated customer's order record.
router.get('/orders/:id/invoice', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order || order.user_id !== me(req)) return res.status(404).send('Order not found.');
  res.type('html').send(renderInvoice(order));
});

router.get('/orders', (req, res) => {
  const orders = db.prepare(`SELECT id, email, name, phone, address, items, sub, disc, tax, ship, grand, coupon, pay, emi_months, emi_monthly, emi_total, delivery, status, txn_id, tracking_id, courier, gift_wrap, gift_msg, created_at
                             FROM orders WHERE user_id = ? ORDER BY created_at DESC`).all(me(req))
    .map(o => ({ ...o, items: JSON.parse(o.items), date: o.created_at }));
  res.json({ ok: true, orders });
});

// Create an order. Requires verified email. Prices and stock are validated
// against the server catalogue — the client is never trusted with money math.
router.post('/orders', requireVerified, ah(async (req, res) => {
  const data = parse(res, schemas.order, req.body);
  if (!data) return;
  const user = req.session.user;

  // Idempotency: a retried request with the same key returns the original order,
  // never a duplicate. (Protects against double-clicks, retries, network replays.)
  if (data.idemKey) {
    const dup = db.prepare('SELECT id, grand, email FROM orders WHERE idem_key = ?').get(data.idemKey);
    if (dup) return res.json({ ok: true, order: dup, duplicate: true });
  }

  // Validate every line against the server catalogue.
  const getOv = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?');
  const lines = [];
  for (const item of data.items) {
    const patch = getOv.get(item.id);
    const override = patch?.data ? JSON.parse(patch.data) : null;
    const baseCat = CATALOG[item.id];
    const cat = baseCat ? { ...baseCat, ...(override || {}) }
      : (item.id.startsWith('custom-') && override && !override.archived
        ? { name: override.name, price: override.price, stock: override.stock ?? 0 } : null);
    if (!cat || override?.archived) return res.status(400).json({ ok: false, error: `Unknown product: ${item.id}.` });
    if (item.price !== cat.price || item.name !== cat.name) {
      return res.status(400).json({ ok: false, error: 'Price mismatch — please refresh and try again.' });
    }
    const stock = override ? (override.stock ?? cat.stock) : cat.stock;
    if (item.qty > stock) {
      return res.status(409).json({ ok: false, error: `Only ${stock} × ${cat.name} available.` });
    }
    lines.push({ ...item, stock });
  }

  const sub = lines.reduce((s, i) => s + i.price * i.qty, 0);

  // Validate coupon server-side (never trust the client's discount math).
  let disc = 0, couponCode = '';
  if (data.coupon) {
    const c = db.prepare('SELECT * FROM coupons WHERE code = ?').get(data.coupon.toUpperCase());
    if (!c) return res.status(400).json({ ok: false, error: 'This discount code is not valid.' });
    if (c.expires_at && new Date(c.expires_at).getTime() <= Date.now()) return res.status(400).json({ ok: false, error: 'This offer has expired.' });
    if (sub < c.min) return res.status(400).json({ ok: false, error: `This code needs a minimum order of ₹${c.min.toLocaleString('en-IN')}.` });
    const eligibleSub = c.brand ? lines.reduce((sum, item) => {
      const row = getOv.get(item.id), patch = row?.data ? JSON.parse(row.data) : {};
      const brand = patch.brand || (CATALOG[item.id] ? 'HORLOGE' : '');
      return brand.toLowerCase() === c.brand.toLowerCase() ? sum + item.price * item.qty : sum;
    }, 0) : sub;
    if (!eligibleSub) return res.status(400).json({ ok: false, error: `This offer applies to ${c.brand} watches only.` });
    disc = c.type === 'pct' ? Math.round(eligibleSub * c.value / 100) : c.value;
    disc = Math.min(disc, eligibleSub);
    couponCode = c.code;
  }

  // SECURITY (2026-11-03 audit): shipping fee must be one of the server-
  // defined tiers — the client may only select a tier, never set an amount.
  const SHIP_TIERS = new Set([0, 2500]);
  if (!SHIP_TIERS.has(data.ship)) {
    return res.status(400).json({ ok: false, error: 'Invalid shipping option.' });
  }
  let ship = (sub - disc) >= FREE_SHIP_THRESHOLD ? 0 : data.ship; // free insured shipping threshold
  if (data.delivery === 'express') ship += EXPRESS_FEE; // priority insured courier
  // Tax is computed on the discounted subtotal, per the store's tax_rate setting.
  const rateRow = db.prepare("SELECT value FROM settings WHERE key = 'tax_rate'").get();
  const taxRate = Number(rateRow?.value ?? '0') || 0;
  const tax = Math.round((sub - disc) * taxRate / 100);
  const GIFT_FEE = 1900;
  const giftFee = data.gift_wrap ? GIFT_FEE : 0;
  const grand = sub - disc + ship + tax + giftFee;
  const emi = data.pay === 'emi' ? (() => {
    const months = data.emi_months;
    const monthlyRate = 0.12 / 12;
    const exact = grand * monthlyRate * (1 + monthlyRate) ** months / ((1 + monthlyRate) ** months - 1);
    const monthly = Math.round(exact);
    return { months, monthly, total: monthly * months };
  })() : null;
  const id = 'HG-' + Date.now().toString(36).toUpperCase().slice(-6) + Math.floor(Math.random() * 36).toString(36).toUpperCase();
  // Live Razorpay orders remain pending until the server verifies the signature.
  const livePayment = data.pay === 'razorpay' && razorpayEnabled();
  const orderStatus = livePayment ? 'Pending' : 'Confirmed';
  const txnId = livePayment ? null : 'TXN-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e6).toString(36).toUpperCase();

  const insert = db.prepare(`INSERT INTO orders
    (id, user_id, email, name, phone, address, items, sub, disc, tax, ship, grand, total, order_number, emi_months, emi_monthly, emi_total, coupon, pay, delivery, status, idem_key, txn_id, gift_wrap, gift_msg)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insert.run(id, user.id, data.email, data.name, data.phone, data.address,
             JSON.stringify(lines.map(({ stock, ...l }) => l)), sub, disc, tax, ship, grand, grand, id,
             emi?.months ?? null, emi?.monthly ?? null, emi?.total ?? null, couponCode, data.pay, data.delivery,
             orderStatus, data.idemKey || null, txnId, data.gift_wrap ? 1 : 0, data.gift_msg || null);

  // Decrement stock through overrides (absolute values, seeded from catalogue).
  const setOv = db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data');
  for (const line of lines) {
    const row = getOv.get(line.id);
    const patch = row ? JSON.parse(row.data) : {};
    setOv.run(line.id, JSON.stringify({ ...patch, stock: Math.max(0, line.stock - line.qty) }));
  }
  // Clear the persisted cart.
  db.prepare('DELETE FROM carts WHERE user_id = ?').run(user.id);

  res.status(201).json({ ok: true, order: { id, grand, email: data.email, txn_id: txnId, status: orderStatus, emi_months: emi?.months ?? null, emi_monthly: emi?.monthly ?? null, emi_total: emi?.total ?? null } });
}));

// Create a Razorpay order from the saved server-calculated total.
router.post('/orders/:id/pay', ah(async (req, res) => {
  const order = db.prepare('SELECT id, user_id, grand, status, pay FROM orders WHERE id = ?').get(req.params.id);
  if (!order || order.user_id !== me(req)) return res.status(404).json({ ok: false, error: 'Order not found.' });
  if (!razorpayEnabled()) return res.json({ ok: true, test_mode: true, message: 'Razorpay credentials are not configured; no payment was attempted.' });
  if (order.pay !== 'razorpay' || order.status !== 'Pending') return res.status(409).json({ ok: false, error: 'This order cannot be paid now.' });
  const gatewayOrder = await createRazorpayOrder(order.id, order.grand * 100, order.id);
  recordPayment({ orderId: order.id, reference: gatewayOrder.id, amount: order.grand, status: 'pending', method: 'razorpay' });
  res.json({ ok: true, razorpay_order_id: gatewayOrder.id, amount: gatewayOrder.amount, currency: gatewayOrder.currency, key_id: config.razorpayKeyId });
}));

// Verify the gateway signature before marking an order paid.
router.post('/orders/:id/pay/verify', ah(async (req, res) => {
  const { razorpay_order_id: gatewayId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  const order = db.prepare('SELECT id, user_id, status FROM orders WHERE id = ?').get(req.params.id);
  if (!order || order.user_id !== me(req)) return res.status(404).json({ ok: false, error: 'Order not found.' });
  if (!razorpayEnabled()) return res.status(503).json({ ok: false, error: 'Live payments are not configured.' });
  if (!gatewayId || !paymentId || !signature || order.status !== 'Pending')
    return res.status(400).json({ ok: false, error: 'Payment details are incomplete or the order is no longer pending.' });
  const pending = db.prepare("SELECT id FROM payments WHERE order_id = ? AND payment_reference = ? AND status = 'pending'").get(order.id, gatewayId);
  if (!pending) return res.status(400).json({ ok: false, error: 'Payment order was not found.' });
  if (!verifyPaymentSignature(gatewayId, paymentId, signature)) return res.status(401).json({ ok: false, error: 'Payment signature is invalid.' });
  db.prepare("UPDATE payments SET payment_reference = ?, status = 'success' WHERE id = ?").run(paymentId, pending.id);
  db.prepare("UPDATE orders SET status = 'Confirmed', txn_id = ? WHERE id = ? AND status = 'Pending'").run(paymentId, order.id);
  res.json({ ok: true });
}));

// Customer cancels their own order (only before it ships) — stock is restored.
router.post('/orders/:id/cancel', requireAuth, ah(async (req, res) => {
  const o = db.prepare('SELECT id, user_id, items, status FROM orders WHERE id = ?').get(req.params.id);
  if (!o || o.user_id !== me(req)) return res.status(404).json({ ok: false, error: 'Order not found.' });
  if (!['Pending', 'Confirmed', 'Preparing'].includes(o.status))
    return res.status(409).json({ ok: false, error: 'This order can no longer be cancelled.' });
  db.prepare("UPDATE orders SET status = 'Cancelled' WHERE id = ?").run(o.id);
  // restore stock
  const getOv = db.prepare('SELECT data FROM product_overrides WHERE product_id = ?');
  const setOv = db.prepare('INSERT INTO product_overrides (product_id, data) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data');
  for (const it of JSON.parse(o.items)) {
    const row = getOv.get(it.id);
    const patch = row ? JSON.parse(row.data) : {};
    const cat = CATALOG[it.id];
    const cur = patch.stock ?? cat?.stock ?? 0;
    setOv.run(it.id, JSON.stringify({ ...patch, stock: cur + it.qty }));
  }
  res.json({ ok: true });
}));

// Customer requests a return on a delivered order.
router.post('/returns', requireAuth, ah(async (req, res) => {
  const { order_id, items, reason } = req.body || {};
  if (!order_id || !Array.isArray(items) || !items.length || items.length > 10)
    return res.status(400).json({ ok: false, error: 'Select at least one item to return.' });
  const o = db.prepare('SELECT id, user_id, items, status FROM orders WHERE id = ?').get(order_id);
  if (!o || o.user_id !== me(req)) return res.status(404).json({ ok: false, error: 'Order not found.' });
  if (o.status !== 'Delivered')
    return res.status(409).json({ ok: false, error: 'Only delivered orders can be returned.' });
  const oItems = JSON.parse(o.items);
  const ret = [];
  for (const it of items) {
    const line = oItems.find(x => x.id === it.id);
    if (!line || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > line.qty)
      return res.status(400).json({ ok: false, error: 'Invalid return quantity.' });
    ret.push({ id: line.id, name: line.name, qty: it.qty });
  }
  // SECURITY (2026-11-03 audit): prevent duplicate return requests for the
  // same order — each approval restores stock, so duplicates mint inventory.
  const existing = db.prepare("SELECT id FROM returns WHERE order_id = ? AND status NOT IN ('Rejected', 'Refunded')").get(order_id);
  if (existing) {
    return res.status(409).json({ ok: false, error: 'A return request already exists for this order.' });
  }
  const id = 'RTN-' + Date.now().toString(36).toUpperCase();
  db.prepare('INSERT INTO returns (id, order_id, user_email, items, reason) VALUES (?,?,?,?,?)')
    .run(id, order_id, req.session.user.email, JSON.stringify(ret), String(reason || '').slice(0, 500));
  res.status(201).json({ ok: true, return_id: id });
}));

router.get('/returns', requireAuth, ah(async (req, res) => {
  const rows = db.prepare('SELECT id, order_id, items, reason, status, created_at FROM returns WHERE user_email = ? ORDER BY created_at DESC')
    .all(req.session.user.email);
  res.json({ ok: true, returns: rows.map(r => ({ ...r, items: JSON.parse(r.items) })) });
}));

router.get('/notifications', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, type, message, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(me(req));
  res.json({ ok: true, notifications: rows.map(n => ({ ...n, title: n.type, body: n.message, read: !!n.read_at })) });
});
router.put('/notifications/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET read_at = datetime(\'now\') WHERE user_id = ? AND read_at IS NULL').run(me(req));
  res.json({ ok: true });
});

export default router;
