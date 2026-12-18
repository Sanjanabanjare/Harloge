// SQLite data layer (node:sqlite, built-in — no native dependencies).
// All queries use prepared statements; the DB file persists between restarts.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

// The data dir may not exist in a fresh checkout/zip — create it.
if (!existsSync(dirname(config.dbPath))) mkdirSync(dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS email_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,            -- 'verify' | 'reset'
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tokens_user ON email_tokens(user_id);
CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL,
  addr TEXT NOT NULL, city TEXT NOT NULL, pin TEXT NOT NULL, state TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS wishlist (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS carts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  items TEXT NOT NULL,           -- JSON array
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
  address TEXT NOT NULL,
  items TEXT NOT NULL,           -- JSON array
  sub INTEGER NOT NULL, disc INTEGER NOT NULL DEFAULT 0,
  ship INTEGER NOT NULL DEFAULT 0, grand INTEGER NOT NULL,
  coupon TEXT NOT NULL DEFAULT '', pay TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Confirmed',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  type TEXT NOT NULL,            -- 'pct' | 'flat'
  value INTEGER NOT NULL, min INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS product_overrides (
  product_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,            -- JSON merge patch
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS newsletter (
  email TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  helpful INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, product_id)
);
CREATE TABLE IF NOT EXISTS review_votes (
  review_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  PRIMARY KEY (review_id, user_email)
);
`);
const _revCols = db.prepare("PRAGMA table_info(reviews)").all().map(c => c.name);
if (!_revCols.includes('images')) db.exec("ALTER TABLE reviews ADD COLUMN images TEXT NOT NULL DEFAULT '[]'");
if (!_revCols.includes('helpful')) db.exec('ALTER TABLE reviews ADD COLUMN helpful INTEGER NOT NULL DEFAULT 0');
db.exec(`
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE TABLE IF NOT EXISTS notify (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, email)
);
CREATE TABLE IF NOT EXISTS price_alerts (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, email)
);
CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
  store TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'viewing', notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date, created_at DESC);
-- Product price chart for the legacy catalog; normalized variant price_history
-- remains available separately for database-backed variants.
CREATE TABLE IF NOT EXISTS catalog_price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL,
  price INTEGER NOT NULL, mrp INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_catalog_price_history_product ON catalog_price_history(product_id, created_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL, email TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '', message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Audit log: who did what, when. Written by admin routes via audit().
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT, actor_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL, user_email TEXT,
  items TEXT NOT NULL, reason TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Requested',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_returns_order ON returns(order_id);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- sessions table for the SQLite session store
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
`);

// Orders gained tax + delivery columns after the original schema shipped.
// SQLite has no ALTER TABLE ... ADD COLUMN IF NOT EXISTS, so check first.
const _orderCols = db.prepare("PRAGMA table_info(orders)").all().map(c => c.name);
if (!_orderCols.includes('tax')) db.exec('ALTER TABLE orders ADD COLUMN tax INTEGER NOT NULL DEFAULT 0');
if (!_orderCols.includes('delivery')) db.exec("ALTER TABLE orders ADD COLUMN delivery TEXT NOT NULL DEFAULT 'standard'");
// Payment hardening: idempotency key (prevents duplicate orders on retry/double-click)
// and gateway transaction id (filled by webhooks when a real gateway is connected).
if (!_orderCols.includes('idem_key')) db.exec('ALTER TABLE orders ADD COLUMN idem_key TEXT');
if (!_orderCols.includes('txn_id')) db.exec('ALTER TABLE orders ADD COLUMN txn_id TEXT');
if (!_orderCols.includes('tracking_id')) db.exec('ALTER TABLE orders ADD COLUMN tracking_id TEXT');
if (!_orderCols.includes('courier')) db.exec('ALTER TABLE orders ADD COLUMN courier TEXT');
if (!_orderCols.includes('gift_wrap')) db.exec('ALTER TABLE orders ADD COLUMN gift_wrap INTEGER NOT NULL DEFAULT 0');
if (!_orderCols.includes('gift_msg')) db.exec('ALTER TABLE orders ADD COLUMN gift_msg TEXT');
if (!_orderCols.includes('order_number')) db.exec('ALTER TABLE orders ADD COLUMN order_number TEXT');
if (!_orderCols.includes('total')) db.exec('ALTER TABLE orders ADD COLUMN total INTEGER');
if (!_orderCols.includes('emi_months')) db.exec('ALTER TABLE orders ADD COLUMN emi_months INTEGER');
if (!_orderCols.includes('emi_monthly')) db.exec('ALTER TABLE orders ADD COLUMN emi_monthly INTEGER');
if (!_orderCols.includes('emi_total')) db.exec('ALTER TABLE orders ADD COLUMN emi_total INTEGER');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idem ON orders(idem_key)');

// Additive commerce schema. Existing endpoints keep using their established
// columns; aliases below make the requested normalized model available while
// preserving all existing records and API behavior.
const addColumn = (table, column, definition) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};
addColumn('users', 'phone', 'TEXT NOT NULL DEFAULT \'\'');
addColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
addColumn('addresses', 'address', "TEXT NOT NULL DEFAULT ''");
addColumn('addresses', 'pincode', "TEXT NOT NULL DEFAULT ''");
addColumn('carts', 'id', 'TEXT');
addColumn('carts', 'session_id', 'TEXT');
addColumn('coupons', 'discount_type', 'TEXT');
addColumn('coupons', 'discount_value', 'INTEGER');
addColumn('coupons', 'expires_at', 'TEXT');
addColumn('coupons', 'brand', "TEXT NOT NULL DEFAULT ''");
addColumn('coupons', 'campaign', "TEXT NOT NULL DEFAULT ''");
addColumn('reviews', 'comment', "TEXT NOT NULL DEFAULT ''");
addColumn('audit_logs', 'entity', "TEXT NOT NULL DEFAULT ''");
db.exec(`
UPDATE addresses SET address = addr, pincode = pin WHERE address = '' OR pincode = '';
UPDATE orders SET order_number = id WHERE order_number IS NULL;
UPDATE orders SET total = grand WHERE total IS NULL;
UPDATE coupons SET discount_type = type WHERE discount_type IS NULL;
UPDATE coupons SET discount_value = value WHERE discount_value IS NULL;
UPDATE reviews SET comment = body WHERE comment = '';
UPDATE audit_logs SET entity = target WHERE entity = '';
UPDATE carts SET id = user_id WHERE id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_number ON orders(order_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_id ON carts(id);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE,
  permissions TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);
CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  logo TEXT, description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft'
);
CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE, color TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0)
);
CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS product_specifications (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  specification_key TEXT NOT NULL, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0), UNIQUE (variant_id, warehouse_id)
);
CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY, cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0), UNIQUE (cart_id, variant_id)
);
CREATE TABLE IF NOT EXISTS wishlists (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS wishlist_items (
  id TEXT PRIMARY KEY, wishlist_id TEXT NOT NULL REFERENCES wishlists(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE (wishlist_id, product_id)
);
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0), unit_price INTEGER NOT NULL CHECK (unit_price >= 0)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  tracking_number TEXT, carrier TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS coupon_usages (
  id TEXT PRIMARY KEY, coupon_id TEXT NOT NULL REFERENCES coupons(code) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_id TEXT REFERENCES payments(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0), status TEXT NOT NULL DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, message TEXT NOT NULL, read_at TEXT
);
CREATE TABLE IF NOT EXISTS price_history (
  id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  old_price INTEGER NOT NULL, new_price INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  "change" INTEGER NOT NULL, reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_images_product_position ON product_images(product_id, position);
CREATE INDEX IF NOT EXISTS idx_inventory_warehouse ON inventory(warehouse_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id);
CREATE INDEX IF NOT EXISTS idx_wishlist_items_list ON wishlist_items(wishlist_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(order_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read_at);
CREATE INDEX IF NOT EXISTS idx_price_history_variant ON price_history(variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON stock_movements(variant_id, created_at DESC);
`);

// Add fields used by the expanded admin console and its payment ledger.
// These additive migrations preserve existing rows and can be re-run safely.
addColumn('categories', 'description', "TEXT NOT NULL DEFAULT ''");
addColumn('payments', 'amount', 'INTEGER NOT NULL DEFAULT 0');
addColumn('payments', 'method', "TEXT NOT NULL DEFAULT ''");
addColumn('payments', 'failure_reason', "TEXT NOT NULL DEFAULT ''");
addColumn('payments', 'created_at', 'TEXT');
db.exec("UPDATE payments SET created_at = datetime('now') WHERE created_at IS NULL");

// Store settings defaults (seeded below); shared by the shop API.
export const SETTING_DEFAULTS = {
  announcement_enabled: '1',
  announcement_text: 'Complimentary insured shipping on orders above ₹5,00,000',
  announcement_link: '/watches.html',
  tax_rate: '0',
  announcement_ends_at: '',
  store_name: 'HORLOGE',
  support_email: 'concierge@horloge.in',
  support_phone: '+91 98200 00000',
};

export const uid = () => randomUUID();

// Audit helper: record an admin/staff action. Call from routes, never trust client input for these fields.
export function audit(req, action, target = '', detail = '') {
  try {
    const u = req.session?.user || {};
    db.prepare('INSERT INTO audit_logs (id, actor_id, actor_email, action, target, entity, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uid(), u.id || null, u.email || '', String(action).slice(0, 60), String(target).slice(0, 120), String(target).slice(0, 120), String(detail).slice(0, 500));
  } catch (e) { console.error('[audit]', e.message); }
}

// ---- users ----
export function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
}
export function findUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}
export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role,
           email_verified: !!u.email_verified, created: u.created_at };
}
export async function createUser({ name, email, password, role = 'customer' }) {
  const password_hash = await bcrypt.hash(password, 12);
  const id = uid();
  db.prepare('INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(id, name.trim(), email.toLowerCase(), password_hash, role);
  return findUserById(id);
}
export async function verifyPassword(user, password) {
  return bcrypt.compare(password, user.password_hash);
}
export async function setPassword(userId, password) {
  const h = await bcrypt.hash(password, 12);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(h, userId);
}

// ---- seed admin + default coupons (idempotent) ----
export async function seed() {
  if (!findUserByEmail(config.adminEmail)) {
    const password_hash = await bcrypt.hash(config.adminPassword, 12);
    db.prepare("INSERT INTO users (id, name, email, password_hash, role, email_verified) VALUES (?, ?, ?, ?, 'admin', 1)")
      .run(uid(), config.adminName, config.adminEmail.toLowerCase(), password_hash);
    console.log(`Seeded admin: ${config.adminEmail}`);
  }
  const defaults = [
    ['HORLOGE10', 'pct', 10, 100000, '10% off orders above ₹1,00,000'],
    ['ATELIER5', 'pct', 5, 0, '5% off your first order'],
    ['GOLD25000', 'flat', 25000, 1000000, '₹25,000 off orders above ₹10,00,000'],
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO coupons (code, type, value, min, description, discount_type, discount_value) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const c of defaults) ins.run(...c, c[1], c[2]);

  const setIns = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(SETTING_DEFAULTS)) setIns.run(k, v);
}
