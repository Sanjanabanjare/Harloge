// HORLOGE QA reliability suite — real-user failure simulation.
//
// Boots the REAL server against a SCRATCH SQLite DB (never the production
// data dir) and hammers the critical journeys the way impatient, unpredictable
// users do: double-clicks, retries after timeouts, concurrent last-unit
// purchases, expired/stale sessions, oversized uploads, duplicate cancels and
// returns.
//
// Run:  node --test test/qa-reliability.test.mjs
// Env:  QA_PORT (default 18081). The suite refuses to run unless DB_PATH
//       points at a horloge-qa scratch directory.
//
// Covers the QA brief (2026-11-03): failure scenarios per critical workflow,
// concurrency, retry/idempotency, payment-adjacent money math, DB integrity.
// Findings that need code changes are reported, never fixed, per the brief's
// Phase 7 gate (fixes wait for emi's approval).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = join(__dirname, '..');
const UPLOAD_DIR = join(SERVER_DIR, '..', 'assets', 'uploads');
const PORT = Number(process.env.QA_PORT || 18081);
const BASE = `http://127.0.0.1:${PORT}`;
const SCRATCH = mkdtempSync(join(tmpdir(), 'horloge-qa-'));
const DB_PATH = join(SCRATCH, 'scratch.db');
if (!DB_PATH.includes('horloge-qa')) {
  throw new Error('QA suite refuses to run without a scratch DB path');
}

let child = null;

async function waitForHealth(tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('server did not become healthy in time');
}

before(async () => {
  child = spawn('node', ['src/index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(PORT), DB_PATH, NODE_ENV: 'test',
           RATE_LIMIT_API_MAX: '2000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  await waitForHealth();
});

after(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 800));
    if (!child.killed) child.kill('SIGKILL');
  }
  rmSync(SCRATCH, { recursive: true, force: true });
});

// ---------- tiny cookie-jar HTTP client ----------
function newJar() { return { cookie: '' }; }

async function req(jar, method, path, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (jar.cookie) headers.cookie = jar.cookie;
  let payload;
  if (body !== undefined && !Buffer.isBuffer(body)) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  } else if (Buffer.isBuffer(body)) {
    payload = body;
  }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie() : [];
  for (const sc of setCookies) {
    const pair = sc.split(';')[0];
    const name = pair.split('=')[0];
    // replace any existing cookie with the same name (handles clearCookie)
    const parts = jar.cookie ? jar.cookie.split(/; */).filter(c => !c.startsWith(name + '=')) : [];
    if (!/Expires=Thu, 01 Jan 1970/i.test(sc)) parts.push(pair);
    jar.cookie = parts.join('; ');
  }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) { try { data = await res.json(); } catch {} }
  else { try { data = await res.text(); } catch {} }
  return { status: res.status, data };
}
const get = (jar, p) => req(jar, 'GET', p);
const post = (jar, p, b, h) => req(jar, 'POST', p, b, h);
const put = (jar, p, b) => req(jar, 'PUT', p, b);

// ---------- user lifecycle helpers ----------
let userSeq = 0;
async function registerUser(verified = true) {
  userSeq++;
  const jar = newJar();
  const email = `qa${Date.now()}${userSeq}@example.com`;
  const r = await post(jar, '/api/auth/register',
    { name: 'QA Buyer', email, password: 'TestPass123!' });
  assert.equal(r.status, 201, 'registration should succeed');
  assert.ok(r.data.user, 'registration returns user');
  if (verified) {
    const url = r.data.devVerificationUrl;
    assert.ok(url, 'dev verification URL expected in non-production');
    const token = new URL(url).searchParams.get('verify');
    const v = await post(jar, '/api/auth/verify/confirm', { token });
    assert.equal(v.status, 200, 'email verification should succeed');
  }
  return { jar, email };
}

async function adminJar() {
  const jar = newJar();
  const r = await post(jar, '/api/auth/login',
    { email: 'admin@horloge.in', password: 'horloge123' });
  assert.equal(r.status, 200, 'admin login should succeed');
  assert.ok(['admin', 'manager'].includes(r.data.user.role));
  return jar;
}

function orderBody(item, idemKey, extra = {}) {
  return {
    name: 'QA Buyer', phone: '+919876543210', email: 'qa@example.com',
    address: '123 Test Street, Andheri West, Mumbai 400053',
    items: [item], coupon: '', pay: 'cod', ship: 0,
    delivery: 'standard', gift_wrap: false, gift_msg: '',
    idemKey, ...extra,
  };
}
const royaleImperiale = { id: 'royale-imperiale', name: 'Royale Impériale', qty: 1, price: 1890000, variant: '' };
// Dedicated products per money-path test so stock consumption never leaks
// between tests (each test must be independent of execution order).
const chronoCorsa = { id: 'chrono-corsa', name: 'Chrono Corsa', qty: 1, price: 620000, variant: '' };
const chronoNuit = { id: 'chrono-nuit', name: 'Chrono Nuit', qty: 1, price: 710000, variant: '' };
const heritageNoir = { id: 'heritage-noir', name: 'Héritage Noir', qty: 1, price: 495000, variant: '' };
const epureBlanc = { id: 'epure-blanc', name: 'Épure Blanc', qty: 1, price: 285000, variant: '' };
const automatiqueCiel = { id: 'automatique-ciel', name: 'Automatique Ciel', qty: 1, price: 395000, variant: '' };

async function catalogStock(productId) {
  const r = await get(newJar(), '/api/shop/catalog');
  assert.equal(r.status, 200);
  const p = r.data.products.find(p => p.id === productId);
  assert.ok(p, `product ${productId} in catalog`);
  return p.stock;
}

// =====================================================================
describe('auth & session edge cases', () => {
  test('double registration with the same email is rejected, no duplicate user', async () => {
    const email = `dup${Date.now()}@example.com`;
    const j1 = newJar(), j2 = newJar();
    const a = await post(j1, '/api/auth/register', { name: 'QA One', email, password: 'TestPass123!' });
    assert.equal(a.status, 201);
    const b = await post(j2, '/api/auth/register', { name: 'QA Two', email, password: 'TestPass123!' });
    assert.equal(b.status, 409, 'second registration must be rejected');
    // the original account still logs in exactly once
    const lj = newJar();
    const l = await post(lj, '/api/auth/login', { email, password: 'TestPass123!' });
    assert.equal(l.status, 200);
  });

  test('wrong password is rejected and creates no session', async () => {
    const { email } = await registerUser(false);
    const jar = newJar();
    const r = await post(jar, '/api/auth/login', { email, password: 'WrongPass999!' });
    assert.equal(r.status, 401);
    const me = await get(jar, '/api/auth/me');
    assert.equal(me.data.user, null, 'failed login must not create a session');
  });

  test('unauthenticated order placement is rejected', async () => {
    const r = await post(newJar(), '/api/account/orders',
      orderBody(royaleImperiale, 'qa-' + randomUUID()));
    assert.equal(r.status, 401);
  });

  test('unverified email cannot check out', async () => {
    const { jar } = await registerUser(false); // NOT verified
    const r = await post(jar, '/api/account/orders',
      orderBody(royaleImperiale, 'qa-' + randomUUID()));
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'UNVERIFIED');
  });

  test('logged-out session cookie is dead (stale session reuse fails)', async () => {
    const { jar } = await registerUser(false);
    const me1 = await get(jar, '/api/auth/me');
    assert.ok(me1.data.user, 'session live before logout');
    const lo = await post(jar, '/api/auth/logout');
    assert.equal(lo.status, 200);
    const me2 = await get(jar, '/api/auth/me');
    assert.equal(me2.data.user, null, 'old cookie must not resurrect the session');
  });
});

// =====================================================================
describe('checkout money path — double-clicks, retries, tampering', () => {
  test('double-click checkout: two parallel submits, one idemKey → exactly one order', async () => {
    const { jar } = await registerUser(true);
    const key = 'qa-' + randomUUID();
    const body = orderBody({ ...chronoCorsa }, key);
    const [a, b] = await Promise.all([
      post(jar, '/api/account/orders', body),
      post(jar, '/api/account/orders', body),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 201], 'one creates, one dedupes');
    const dup = a.status === 200 ? a : b;
    assert.equal(dup.data.duplicate, true);
    assert.equal(a.data.order.id, b.data.order.id, 'both responses reference the same order');
    const orders = await get(jar, '/api/account/orders');
    const mine = orders.data.orders.filter(o => o.grand === a.data.order.grand);
    assert.equal(mine.length, 1, 'exactly one order persisted');
  });

  test('retry after a lost response: same idemKey sequential → duplicate, no new order', async () => {
    const { jar } = await registerUser(true);
    const key = 'qa-' + randomUUID();
    const first = await post(jar, '/api/account/orders', orderBody({ ...chronoNuit }, key));
    assert.equal(first.status, 201);
    // simulate the client never seeing the response and retrying
    const retry = await post(jar, '/api/account/orders', orderBody({ ...chronoNuit }, key));
    assert.equal(retry.status, 200);
    assert.equal(retry.data.duplicate, true);
    assert.equal(retry.data.order.id, first.data.order.id);
  });

  test('price tampering is rejected — client money math is never trusted', async () => {
    const { jar } = await registerUser(true);
    const cheap = { ...heritageNoir, price: 1000 }; // real price 495000
    const r = await post(jar, '/api/account/orders', orderBody(cheap, 'qa-' + randomUUID()));
    assert.equal(r.status, 400);
    const orders = await get(jar, '/api/account/orders');
    assert.equal(orders.data.orders.length, 0, 'no order persisted from tampered request');
  });

  test('shipping-fee tampering is rejected (regression: 2026-11-03 audit fix)', async () => {
    const { jar } = await registerUser(true);
    const r = await post(jar, '/api/account/orders',
      orderBody({ ...epureBlanc }, 'qa-' + randomUUID(), { ship: 99999 }));
    assert.equal(r.status, 400, 'client-supplied shipping fee must be rejected');
    assert.match(r.data.error, /shipping/i);
  });

  test('invalid coupon is rejected, valid coupon math is server-computed', async () => {
    const { jar } = await registerUser(true);
    const bad = await post(jar, '/api/account/orders',
      orderBody({ ...automatiqueCiel }, 'qa-' + randomUUID(), { coupon: 'NOPE99' }));
    assert.equal(bad.status, 400);
    // HORLOGE10 = 10% off above ₹1,00,000; server must compute the discount
    const good = await post(jar, '/api/account/orders',
      orderBody({ ...automatiqueCiel }, 'qa-' + randomUUID(), { coupon: 'horloge10' }));
    assert.equal(good.status, 201);
    const orders = await get(jar, '/api/account/orders');
    const o = orders.data.orders.find(x => x.id === good.data.order.id);
    assert.equal(o.disc, 39500, '10% of 395000 computed server-side');
    assert.equal(o.grand, o.sub - o.disc + o.ship + o.tax + (o.gift_wrap ? 1900 : 0));
  });

  test('ordering more than available stock is rejected', async () => {
    const { jar } = await registerUser(true);
    const stock = await catalogStock('epure-onyx');
    const r = await post(jar, '/api/account/orders',
      orderBody({ id: 'epure-onyx', name: 'Épure Onyx', qty: stock + 5, price: 315000, variant: '' },
        'qa-' + randomUUID()));
    assert.equal(r.status, 409);
  });
});

// =====================================================================
describe('concurrency — the last-unit race', () => {
  test('two users buying the last unit in parallel: exactly one wins, stock never negative', async () => {
    const aj = await adminJar();
    // pin stock to exactly 1 via admin override
    const set = await put(aj, '/api/admin/products/royale-imperiale', { stock: 1 });
    assert.equal(set.status, 200);
    assert.equal(await catalogStock('royale-imperiale'), 1);

    const u1 = await registerUser(true);
    const u2 = await registerUser(true);
    // TRUE parallelism: both requests in flight at once (not sequential)
    const [r1, r2] = await Promise.all([
      post(u1.jar, '/api/account/orders', orderBody({ ...royaleImperiale }, 'qa-' + randomUUID())),
      post(u2.jar, '/api/account/orders', orderBody({ ...royaleImperiale }, 'qa-' + randomUUID())),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409], 'exactly one buyer wins the last unit');
    const stock = await catalogStock('royale-imperiale');
    assert.ok(stock >= 0, 'stock must never go negative');
    assert.equal(stock, 0, 'the single unit was sold exactly once');
    const o1 = await get(u1.jar, '/api/account/orders');
    const o2 = await get(u2.jar, '/api/account/orders');
    assert.equal(o1.data.orders.length + o2.data.orders.length, 1, 'exactly one order exists');
    // restore stock for other tests
    await put(aj, '/api/admin/products/royale-imperiale', { stock: 2 });
  });
});

// =====================================================================
describe('cancel & returns', () => {
  async function placeOrder() {
    const { jar } = await registerUser(true);
    const r = await post(jar, '/api/account/orders',
      orderBody({ id: 'epure-blanc', name: 'Épure Blanc', qty: 1, price: 285000, variant: '' },
        'qa-' + randomUUID()));
    assert.equal(r.status, 201);
    return { jar, orderId: r.data.order.id };
  }
  async function moveTo(aj, orderId, status) {
    const r = await put(aj, `/api/admin/orders/${orderId}/status`, { status });
    assert.equal(r.status, 200, `move to ${status}`);
  }

  test('double cancel: first succeeds, second is rejected, stock restored exactly once', async () => {
    const aj = await adminJar();
    const before = await catalogStock('epure-blanc');
    const { jar, orderId } = await placeOrder();
    assert.equal(await catalogStock('epure-blanc'), before - 1);
    const c1 = await post(jar, `/api/account/orders/${orderId}/cancel`);
    assert.equal(c1.status, 200);
    const c2 = await post(jar, `/api/account/orders/${orderId}/cancel`);
    assert.equal(c2.status, 409, 'second cancel must be rejected');
    assert.equal(await catalogStock('epure-blanc'), before, 'stock restored exactly once, not twice');
  });

  test('a delivered order cannot be cancelled', async () => {
    const aj = await adminJar();
    const { jar, orderId } = await placeOrder();
    for (const s of ['Preparing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'])
      await moveTo(aj, orderId, s);
    const c = await post(jar, `/api/account/orders/${orderId}/cancel`);
    assert.equal(c.status, 409);
  });

  test('return request on a non-delivered order is rejected', async () => {
    const { jar, orderId } = await placeOrder(); // still Confirmed
    const r = await post(jar, '/api/account/returns',
      { order_id: orderId, items: [{ id: 'epure-blanc', qty: 1 }], reason: 'changed mind' });
    assert.equal(r.status, 409);
  });

  test('duplicate return requests for one order are rejected (regression: 2026-11-03 audit fix)', async () => {
    const aj = await adminJar();
    const { jar, orderId } = await placeOrder();
    for (const s of ['Preparing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'])
      await moveTo(aj, orderId, s);
    const body = { order_id: orderId, items: [{ id: 'epure-blanc', qty: 1 }], reason: 'changed mind' };
    const r1 = await post(jar, '/api/account/returns', body);
    assert.equal(r1.status, 201);
    const r2 = await post(jar, '/api/account/returns', body);
    assert.equal(r2.status, 409, 'second return request must be rejected');
  });

  test('refunded return restores stock exactly once even if approved twice', async () => {
    const aj = await adminJar();
    const before = await catalogStock('epure-blanc');
    const { jar, orderId } = await placeOrder();
    for (const s of ['Preparing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'])
      await moveTo(aj, orderId, s);
    const rr = await post(jar, '/api/account/returns',
      { order_id: orderId, items: [{ id: 'epure-blanc', qty: 1 }], reason: 'defect' });
    assert.equal(rr.status, 201);
    const returnId = rr.data.return_id;
    const a1 = await put(aj, `/api/admin/returns/${returnId}`, { status: 'Refunded' });
    assert.equal(a1.status, 200);
    assert.equal(await catalogStock('epure-blanc'), before, 'stock restored once');
    const a2 = await put(aj, `/api/admin/returns/${returnId}`, { status: 'Refunded' });
    assert.equal(a2.status, 409, 'second refund must be rejected — no phantom stock');
    assert.equal(await catalogStock('epure-blanc'), before, 'stock unchanged by rejected re-refund');
  });
});

// =====================================================================
describe('robustness — uploads, webhooks, exposure, state machine', () => {
  test('oversized upload (>5MB) is rejected and leaves no file behind', async () => {
    const { jar } = await registerUser(true);
    const before = new Set(readdirSync(UPLOAD_DIR));
    const big = Buffer.alloc(6 * 1024 * 1024, 0x89);
    big[0] = 0x89; big[1] = 0x50; big[2] = 0x4e; big[3] = 0x47; // PNG magic, still over limit
    const boundary = '----qa' + randomUUID().replace(/-/g, '');
    const part =
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="big.png"\r\n` +
      `Content-Type: image/png\r\n\r\n`;
    const end = `\r\n--${boundary}--\r\n`;
    const payload = Buffer.concat([Buffer.from(part), big, Buffer.from(end)]);
    const r = await req(jar, 'POST', '/api/account/upload', payload,
      { 'content-type': `multipart/form-data; boundary=${boundary}` });
    assert.equal(r.status, 400, 'oversized upload must be rejected');
    const after = new Set(readdirSync(UPLOAD_DIR));
    assert.deepEqual([...after].filter(f => !before.has(f)), [], 'no partial file left behind');
  });

  test('razorpay webhook without a configured secret fails honestly (503), not silently', async () => {
    const r = await post(newJar(), '/api/shop/webhooks/razorpay', { fake: 'payload' });
    assert.equal(r.status, 503, 'unconfigured webhook must not pretend to verify payments');
  });

  test('server internals are not downloadable (regression: critical 2026-11-03 audit fix)', async () => {
    const j = newJar();
    for (const p of ['/server/data/horloge.db', '/server/src/db.js', '/server/package.json']) {
      const r = await get(j, p);
      assert.equal(r.status, 404, `${p} must not be served`);
    }
  });

  test('order status state machine rejects illegal jumps (regression: 2026-11-03 audit fix)', async () => {
    const aj = await adminJar();
    const { jar } = await registerUser(true);
    const o = await post(jar, '/api/account/orders',
      orderBody({ id: 'epure-onyx', name: 'Épure Onyx', qty: 1, price: 315000, variant: '' },
        'qa-' + randomUUID()));
    assert.equal(o.status, 201);
    const bad = await put(aj, `/api/admin/orders/${o.data.order.id}/status`, { status: 'Delivered' });
    assert.equal(bad.status, 409, 'Confirmed → Delivered skip must be rejected');
    const good = await put(aj, `/api/admin/orders/${o.data.order.id}/status`, { status: 'Preparing' });
    assert.equal(good.status, 200, 'legal transition still works');
  });
});
