/* HORLOGE core: helpers, store, chrome (header/footer), cart drawer, search. */
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Focus trap for modals (2026-11-03 accessibility): keeps keyboard focus
   inside an open modal; Escape closes. Call with the modal element. */
function trapFocus(modal, onClose) {
  const sel = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const handler = e => {
    if (e.key === 'Escape' && onClose) { onClose(); return; }
    if (e.key !== 'Tab') return;
    const els = [...modal.querySelectorAll(sel)].filter(el => el.offsetParent !== null);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  modal.addEventListener('keydown', handler);
  return () => modal.removeEventListener('keydown', handler);
}
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const FREE_SHIP = 500000; // complimentary insured shipping above this

function toast(msg, ms){
  let t = $('#toast');
  if(!t){ t = document.createElement('div'); t.id='toast'; t.className='toast'; t.setAttribute('role','status'); document.body.appendChild(t); }
  t.innerHTML = msg;
  t.classList.add('show');
  clearTimeout(t._tm);
  t._tm = setTimeout(()=>t.classList.remove('show'), ms || 2600);
}

/* ---------- backend API client + sync ----------
   The boutique works standalone (localStorage demo mode). When the Express
   backend is reachable (same origin /api/health), auth and persistence move
   to the server: sessions in httpOnly cookies, data in SQLite. Local writes
   stay synchronous for instant UI; they are pushed to the server in the
   background. The server is the source of truth after login (state pull). */
const Api = {
  on: false,          // backend detected
  user: null,         // server session user (null = guest)
  _ready: null,
  get ready(){ return this._ready || Promise.resolve(false); },

  async probe() {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch('/api/health', { signal: ctl.signal, credentials: 'same-origin' });
      clearTimeout(t);
      const j = await r.json().catch(() => null);
      this.on = !!(j && j.backend);
    } catch (e) { this.on = false; }
    return this.on;
  },

  async req(method, path, body) {
    const r = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Request failed. Please try again.'); e.status = r.status; e.code = j.code; throw e; }
    return j;
  },
  get(p)    { return this.req('GET', p); },
  post(p, b){ return this.req('POST', p, b); },
  put(p, b) { return this.req('PUT', p, b); },
  del(p, b) { return this.req('DELETE', p, b); },
};

const Sync = {
  quiet: false,   // true while hydrating from server (don't push back)
  _t: null,
  push(what) {
    if (!Api.on || !Api.user || this.quiet) return;
    clearTimeout(this._t);
    this._t = setTimeout(() => this._push(what).catch(() => {}), 700);
  },
  async _push(what) {
    if (!Api.on || !Api.user) return;
    if (what === 'cart') await Api.put('/account/cart', { items: Store.cart });
    else if (what === 'wishlist') {
      const server = (await Api.get('/account/wishlist')).wishlist || [];
      const local = Store.wishlist;
      for (const id of local) if (!server.includes(id)) await Api.put('/account/wishlist', { product_id: id });
      for (const id of server) if (!local.includes(id)) await Api.del('/account/wishlist/' + encodeURIComponent(id));
    }
    else if (what === 'addresses') { /* addresses are written through Api directly */ }
    else if (what === 'coupons') { /* admin-only, written through Api directly */ }
    else if (what === 'overrides') { /* admin-only, written through Api directly */ }
  },
  // Pull server state into the local cache (source of truth after login).
  // Concurrent pulls are deduplicated; guest-local cart/wishlist are MERGED
  // with the server's (never wiped), then pushed back so both sides converge.
  _pullPromise: null,
  pull() {
    if (!Api.on) return Promise.resolve(false);
    if (!this._pullPromise) this._pullPromise = this._doPull().finally(() => { this._pullPromise = null; });
    return this._pullPromise;
  },
  async _doPull() {
    let me;
    try { me = await Api.get('/auth/me'); } catch (e) { return false; }
    Api.user = me.user || null;
    if (!Api.user) return false;
    const s = await Api.get('/account/state');
    this.quiet = true;
    try {
      Store.user = { name: s.user.name, email: s.user.email, role: s.user.role,
                     email_verified: s.user.email_verified, viaBackend: true };
      DB.write('addresses', s.addresses);
      DB.write('wishlist', [...new Set([...(s.wishlist || []), ...DB.read('wishlist', [])])]);
      DB.write('cart', mergeCarts(s.cart || [], DB.read('cart', [])));
      DB.write('orders', s.orders);
      DB.write('coupons', s.coupons);
      DB.write('products', s.productOverrides);
    } finally { this.quiet = false; }
    // converge: push the merged state back to the server
    try { await Api.put('/account/cart', { items: DB.read('cart', []) }); } catch (e) {}
    try { await this._push('wishlist'); } catch (e) {}
    UI.renderCart(); UI.updateCounts(); UI.syncHearts();
    return true;
  },
  async pullOverrides() {
    if (!Api.on) return;
    try {
      const j = await Api.get('/shop/catalog');
      this.quiet = true;
      try { DB.write('products', j.overrides || {}); } finally { this.quiet = false; }
    } catch (e) {}
  },
  // Admin: pull orders/customers/coupons/product-overrides into the local cache
  // so the existing admin views render unchanged; writes go through the API.
  async pullAdmin() {
    if (!Api.on) return false;
    const [orders, customers, coupons, products] = await Promise.all([
      Api.get('/admin/orders'), Api.get('/admin/customers'),
      Api.get('/admin/coupons'), Api.get('/admin/products'),
    ]);
    this.quiet = true;
    try {
      DB.write('orders', orders.orders);
      DB.write('users', customers.customers.map(c => ({ name: c.name, email: c.email, created: c.created_at })));
      DB.write('coupons', coupons.coupons.map(c => ({ code: c.code, type: c.type, value: c.value, min: c.min, desc: c.description, expires_at:c.expires_at, brand:c.brand, campaign:c.campaign })));
      const ov = {};
      for (const p of products.products) { const { id, ...rest } = p; ov[id] = rest; }
      DB.write('products', ov);
    } finally { this.quiet = false; }
    return true;
  },
};

/* ---------- store settings (announcement bar, tax rate, …) ----------
   Backend: GET /shop/settings. Demo mode: built-in defaults. */
const DEFAULT_SETTINGS = {
  announcement_enabled: '1',
  announcement_text: 'Complimentary insured shipping across India on orders above ₹5,00,000',
  announcement_link: 'watches.html',
  announcement_ends_at: '', // ISO date for the countdown; empty = no countdown
  tax_rate: '0', // percent; 0 = taxes included in price
  store_name: 'HORLOGE',
  support_email: 'concierge@horloge.in',
  support_phone: '+91 98200 00000',
};
const Settings = {
  _cache: null,
  async get(){
    if (this._cache) return this._cache;
    let s = { ...DEFAULT_SETTINGS };
    if (Api.on) {
      try { const j = await Api.get('/shop/settings'); s = { ...s, ...(j.settings || {}) }; }
      catch (e) { /* fall back to defaults */ }
    } else {
      Object.assign(s, DB.read('settings', {}));
    }
    this._cache = s;
    return s;
  },
  taxRate(){ const r = Number((this._cache || {}).tax_rate || 0); return isNaN(r) ? 0 : r; },
  invalidate(){ this._cache = null; },
};

/* ---------- recently viewed ---------- */
const Recent = {
  push(id){
    let r = DB.read('recent', []);
    r = [id, ...r.filter(x => x !== id)].slice(0, 8);
    DB.write('recent', r);
  },
  list(){ return DB.read('recent', []).map(getProduct).filter(Boolean); },
};
/* ---------- persistent store (demo backend layer) ---------- */
const DB = {
  read(k, fb){ try{ const v = localStorage.getItem('horloge:'+k); return v ? JSON.parse(v) : fb; }catch(e){ return fb; } },
  write(k, v){ try{ localStorage.setItem('horloge:'+k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem('horloge:'+k); }catch(e){} }
};

const Store = {
  boughtWeek: {},  // product_id -> units sold in last 7 days (from /api/shop/bought-week)
  async loadBoughtWeek(){
    if (!Api.on) return;
    try { const j = await Api.get('/shop/bought-week'); this.boughtWeek = j.counts || {}; }
    catch(e){ this.boughtWeek = {}; }
  },
  get cart(){ return DB.read('cart', []); },
  set cart(v){ DB.write('cart', v); UI.renderCart(); Sync.push('cart'); },
  get wishlist(){ return DB.read('wishlist', []); },
  set wishlist(v){ DB.write('wishlist', v); UI.syncHearts(); UI.updateCounts(); Sync.push('wishlist'); },
  get user(){ return DB.read('user', null); },
  set user(v){ v ? DB.write('user', v) : DB.del('user'); UI.updateCounts(); },
  get users(){ return DB.read('users', []); },
  set users(v){ DB.write('users', v); },
  get orders(){ return DB.read('orders', []); },
  set orders(v){ DB.write('orders', v); },
  // units sold per product id (non-cancelled orders) — powers Best Seller badges & sorts
  unitsSold(){ const m={}; this.orders.filter(o=>o.status!=='Cancelled').forEach(o=>(o.items||[]).forEach(i=>{ m[i.id]=(m[i.id]||0)+(i.qty||1); })); return m; },
  isBestSeller(id){ const m=this.unitsSold(); const ids=Object.keys(m); if(!ids.length) return false;
    const top=Math.max(...ids.map(k=>m[k])); return top>0 && (m[id]||0)>=top; },
  get coupons(){ const c = DB.read('coupons', null); return c || COUPONS.map(x=>({...x})); },
  set coupons(v){ DB.write('coupons', v); },
  get productOverrides(){ return DB.read('products', {}); },
  set productOverrides(v){ DB.write('products', v); },
  get addresses(){ return DB.read('addresses', []); },
  set addresses(v){ DB.write('addresses', v); },
  get saved(){ return DB.read('saved', []); },   // save-for-later (cart companion)
  set saved(v){ DB.write('saved', v); },
};

/* ---------- cart merge (guest-local + server converge on login) ---------- */
function mergeCarts(serverItems, localItems) {
  const map = new Map();
  for (const it of [...(serverItems || []), ...(localItems || [])]) {
    const key = (it.key || `${it.id}|${it.variant || ''}`);
    const cur = map.get(key);
    if (cur) cur.qty = Math.min(99, cur.qty + it.qty);
    else map.set(key, { key, id: it.id, qty: Math.min(99, it.qty), variant: it.variant || '' });
  }
  return [...map.values()];
}

/* ---------- image URL sanitization (2026-11-03 audit) ----------
   Staff-controlled img/img2 values are sanitized here, at the single merge
   point, so no render site can break out of the src="..." attribute. */
function safeImgUrl(u){
  if (typeof u !== 'string') return '';
  const s = u.trim();
  // Allow only known-safe locations: local uploads and Unsplash CDN.
  // Anything else (javascript:, data:, external hosts, quote breakouts)
  // is replaced with an empty string.
  if (/^(https:\/\/images\.unsplash\.com\/|\/assets\/uploads\/)[A-Za-z0-9._\/:?=&%+\-]*$/.test(s)) return s;
  return '';
}
function allProducts(){
  const ov = Store.productOverrides;
  const clean = p => {
    const c = {...p};
    if ('img' in c) c.img = safeImgUrl(c.img) || p.img;
    if ('img2' in c) c.img2 = safeImgUrl(c.img2);
    if (Array.isArray(c.imageGallery)) c.imageGallery = c.imageGallery.map(safeImgUrl).filter(Boolean);
    return c;
  };
  const list = PRODUCTS.map(p => ov[p.id] ? clean({...p, ...ov[p.id]}) : {...p});
  Object.keys(ov).forEach(id => { if(id.startsWith('custom-') && !list.find(p=>p.id===id)) list.push(clean({...ov[id]})); });
  return list.filter(p => !p.archived);
}
function getProduct(id){ return allProducts().find(p=>p.id===id); }
function collName(id){ const c = COLLECTIONS.find(c=>c.id===id); return c ? c.name : id; }

/* ---------- cart ops ---------- */
const Cart = {
  items(){ return Store.cart; },
  count(){ return Store.cart.reduce((s,x)=>s+x.qty,0); },
  subtotal(){ return Store.cart.reduce((s,x)=>{ const p=getProduct(x.id); return s + (p?p.price*x.qty:0); },0); },
  add(id, qty, variant){
    qty = qty || 1;
    const p = getProduct(id); if(!p) return;
    if(p.stock <= 0){ toast('This piece is currently unavailable.'); return; }
    const cart = Store.cart;
    const key = id + '|' + (variant || '');
    const line = cart.find(x=>x.key===key);
    const inCart = cart.filter(x=>x.id===id).reduce((s,x)=>s+x.qty,0);
    if(inCart + qty > p.stock){ toast(`Only <b>${p.stock}</b> available — your bag already holds ${inCart}.`); return; }
    if(line) line.qty += qty; else cart.push({key, id, qty, variant: variant || ''});
    Store.cart = cart;
    toast(`<b>${esc(p.name)}</b> added to your bag.`);
    // add-to-cart animation: the bag icon pulses
    const bb=$('#bagBtn');
    if(bb){ bb.classList.remove('pulse'); void bb.offsetWidth; bb.classList.add('pulse'); }
  },
  setQty(key, qty){
    let cart = Store.cart;
    const line = cart.find(x=>x.key===key); if(!line) return;
    const p = getProduct(line.id);
    if(qty <= 0) cart = cart.filter(x=>x.key!==key);
    else { if(p && qty > p.stock){ toast(`Only <b>${p.stock}</b> available.`); return; } line.qty = qty; }
    Store.cart = cart;
  },
  setVariant(key, variant){
    const cart = Store.cart;
    const line = cart.find(x=>x.key===key); if(!line) return;
    // variant is part of the line identity — changing it re-keys the line
    const newKey = line.id + '|' + variant;
    const existing = cart.find(x=>x.key===newKey);
    if(existing && existing!==line){ existing.qty=Math.min(99,existing.qty+line.qty); Store.cart=cart.filter(x=>x!==line); }
    else { line.variant=variant; line.key=newKey; Store.cart=cart; }
    toast(`Updated to <b>${esc(variant)}</b>.`);
  },
  remove(key){ Store.cart = Store.cart.filter(x=>x.key!==key); },
  clear(){ Store.cart = []; }
};

const Wish = {
  has(id){ return Store.wishlist.includes(id); },
  toggle(id){
    let w = Store.wishlist;
    const p = getProduct(id);
    if(w.includes(id)){ w = w.filter(x=>x!==id); toast(`Removed <b>${esc(p?p.name:id)}</b> from wishlist.`); }
    else { w.push(id); toast(`<b>${esc(p?p.name:id)}</b> saved to your wishlist.`); }
    Store.wishlist = w;
  }
};

/* ---------- compare (max 3, localStorage) ---------- */
const Compare = {
  MAX: 3,
  get ids(){ return DB.read('compare', []); },
  set ids(v){ DB.write('compare', v); },
  has(id){ return this.ids.includes(id); },
  toggle(id){
    let c = this.ids;
    const p = getProduct(id);
    if(c.includes(id)){ c = c.filter(x=>x!==id); toast(`Removed <b>${esc(p?p.name:id)}</b> from compare.`); }
    else {
      if(c.length >= this.MAX){ toast(`Compare holds ${this.MAX} watches — remove one first.`); return; }
      c.push(id); toast(`<b>${esc(p?p.name:id)}</b> added to compare.`);
    }
    this.ids = c; UI.renderCompareTray();
  },
  clear(){ this.ids = []; UI.renderCompareTray(); }
};

/* ---------- auth (client-side demo — see README for production path) ---------- */
function hashPw(s){ let h=5381; for(let i=0;i<s.length;i++) h=((h<<5)+h+s.charCodeAt(i))>>>0; return 'h'+h.toString(36); }
const Auth = {
  register(name, email, pw){
    email = email.trim().toLowerCase();
    if(Store.users.find(u=>u.email===email)) return {err:'An account with this email already exists.'};
    const u = { name:name.trim(), email, pw:hashPw(pw), created:new Date().toISOString(), role:'customer' };
    const users = Store.users; users.push(u); Store.users = users;
    Store.user = { name:u.name, email:u.email, role:u.role };
    return {ok:true};
  },
  login(email, pw){
    email = email.trim().toLowerCase();
    if(email==='admin@horloge.in' && pw==='horloge123'){ Store.user={name:'Atelier Admin', email, role:'admin'}; return {ok:true, admin:true}; }
    const u = Store.users.find(u=>u.email===email);
    if(!u || u.pw!==hashPw(pw)) return {err:'Email or password is incorrect.'};
    Store.user = { name:u.name, email:u.email, role:u.role||'customer' };
    return {ok:true};
  },
  logout(){ Store.user = null; },
  requestReset(email){
    email = email.trim().toLowerCase();
    const u = Store.users.find(u=>u.email===email);
    if(!u) return {err:'No account found with that email.'};
    return {ok:true, token:'demo-reset-'+Math.random().toString(36).slice(2,10)};
  }
};

/* ---------- chrome: header / footer ---------- */
const ICONS = {
  sun:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
  moon:'<svg viewBox="0 0 24 24"><path d="M20.2 15.5A8.5 8.5 0 0 1 8.5 3.8 8.6 8.6 0 1 0 20.2 15.5z"/></svg>',
  search:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  heart:'<svg viewBox="0 0 24 24"><path d="M12 21C7 16.5 3 13.3 3 9.5 3 7 5 5 7.5 5c1.7 0 3.3.9 4.5 2.6C13.2 5.9 14.8 5 16.5 5 19 5 21 7 21 9.5c0 3.8-4 7-9 11.5z"/></svg>',
  bag:'<svg viewBox="0 0 24 24"><path d="M6 8h15l-1.5 12.5H7.5L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/></svg>',
  menu:'<svg viewBox="0 0 24 24"><path d="M3 7h18M3 12h18M3 17h18"/></svg>',
  wa:'<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.7-1.3 1.3-1.9 1.4-.5.1-1.1.2-3.5-.7-2.9-1.2-4.8-4.1-4.9-4.3-.1-.2-1.2-1.6-1.2-3.1s.8-2.2 1-2.5c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.5.5c-.2.2-.3.4-.1.7.2.3.9 1.5 2 2.4 1.4 1.2 2.5 1.6 2.9 1.8.3.2.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.6.4 0 .1 0 .6-.2 1.4z"/></svg>',
  ig:'<svg viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.9.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.9.1s-3.6 0-4.9-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 4 4 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zm0 3.6a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zm0 10.2a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.4-10.5a1.4 1.4 0 1 0 0 2.9 1.4 1.4 0 0 0 0-2.9z"/></svg>',
  x:'<svg viewBox="0 0 24 24"><path d="M17.7 3H21l-7.3 8.3L22 21h-6.8l-4.7-6.1L4.9 21H1.6l7.8-8.9L2 3h7l4.3 5.7L17.7 3zm-1.2 16h1.9L7.1 4.9H5L16.5 19z"/></svg>',
  yt:'<svg viewBox="0 0 24 24"><path d="M23 12s0-3.9-.5-5.6c-.3-1-1.1-1.8-2.1-2C18.6 4 12 4 12 4s-6.6 0-8.4.4c-1 .3-1.8 1-2.1 2C1 8.1 1 12 1 12s0 3.9.5 5.6c.3 1 1.1 1.8 2.1 2 1.8.4 8.4.4 8.4.4s6.6 0 8.4-.4c-1 0 0 0 0 0 1-.3 1.8-1 2.1-2 .5-1.7.5-5.6.5-5.6zM9.8 15.5v-7l6 3.5-6 3.5z"/></svg>'
};

const Theme = {
  mode(){ return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'; },
  set(mode){
    const next = mode === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('horloge-color-mode', next); } catch {}
    const button = document.querySelector('#themeToggle');
    if (button) {
      const light = next === 'light';
      button.innerHTML = light ? ICONS.moon : ICONS.sun;
      button.setAttribute('aria-label', `Switch to ${light ? 'dark' : 'light'} mode`);
      button.title = `Switch to ${light ? 'dark' : 'light'} mode`;
      button.setAttribute('aria-pressed', String(light));
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = next === 'light' ? '#f6f3ed' : '#0a0a0c';
  },
  toggle(){ this.set(this.mode() === 'dark' ? 'light' : 'dark'); },
};

const NAV = [
  ['Home','index.html'],['Watches','watches.html'],['New Arrivals','new-arrivals.html'],['Collections','collections.html'],['Find a Watch','finder.html'],
  ['Our Craft','craft.html'],['Our Story','story.html'],['Contact','contact.html']
];

/* srcset for Unsplash (imgix) images: 400/800/1200w variants */
function srcset(url){
  if(!url || !/unsplash\.com/.test(url)) return '';
  const mk=w=>url.replace(/([?&])w=\d+/,'$1w='+w);
  return [400,800,1200].map(w=>`${mk(w)} ${w}w`).join(', ');
}

const UI = {
  mount(){
    this.header(); this.footer(); this.searchOverlay(); this.cartDrawer(); this.mobileNav();
    Theme.set(Theme.mode());
    $('#themeToggle')?.addEventListener('click', () => Theme.toggle());
    this.updateCounts(); this.bindGlobal(); this.bindAcctMenu(); this.reveal(); this.accordions(); this.renderCompareTray();
    if (typeof Assistant !== 'undefined') Assistant.mount();
    document.querySelectorAll('.news-form').forEach(f=>this.newsletter(f));
    const solid = document.body.dataset.solid === '1';
    const onScroll = ()=> {
      const head = $('.site-head');
      head.classList.toggle('scrolled', window.scrollY > 40 || solid);
      const bar = $('#announceBar');
      head.style.top = window.scrollY <= 40 && bar && !bar.hidden ? `${bar.offsetHeight}px` : '0px';
    };
    window.addEventListener('scroll', onScroll, {passive:true});
    window.addEventListener('resize', onScroll, {passive:true});
    this.syncHeaderOffset = onScroll;
    onScroll();
    // Backend probe: if the Express API is reachable, sessions + persistence
    // move server-side. Non-blocking — the page works either way.
    Api._ready = Api.probe().then(async on => {
      if (on) await Sync.pull().catch(() => {});
      Settings.invalidate();
      await this.announce(); // refresh with server-side settings once known
      Store.loadBoughtWeek(); // real "bought this week" counts for product cards
      return on;
    });
    this.announce(); // immediate render from defaults / local settings
  },

  /* Announcement bar: driven by store settings (admin-editable), dismissible,
     with an optional countdown (announcement_ends_at = ISO date). */
  async announce(){
    const bar = $('#announceBar'); if(!bar) return;
    if (bar._cdTimer) { clearInterval(bar._cdTimer); bar._cdTimer = null; }
    const s = await Settings.get();
    if (s.announcement_enabled !== '1' || !s.announcement_text) { bar.hidden = true; this.syncHeaderOffset?.(); return; }
    const dismissed = DB.read('annhide', '');
    if (dismissed === s.announcement_text) { bar.hidden = true; this.syncHeaderOffset?.(); return; }
    const link = s.announcement_link ? ` <a href="${esc(s.announcement_link)}" style="color:var(--gold-2);text-decoration:underline;text-underline-offset:3px">Discover</a>` : '';
    bar.innerHTML = `<span>${esc(s.announcement_text)}</span>${link}<span class="ann-count" id="annCount" hidden></span><button class="ann-x" aria-label="Dismiss announcement">×</button>`;
    bar.hidden = false;
    this.syncHeaderOffset?.();
    bar.querySelector('.ann-x').addEventListener('click', ()=>{
      DB.write('annhide', s.announcement_text); bar.hidden = true;
      this.syncHeaderOffset?.();
      if (bar._cdTimer) { clearInterval(bar._cdTimer); bar._cdTimer = null; }
    });
    // optional countdown
    const ends = s.announcement_ends_at ? new Date(s.announcement_ends_at).getTime() : 0;
    if (ends > Date.now()) {
      const cd = $('#annCount'); cd.hidden = false;
      const tick = ()=>{
        const ms = ends - Date.now();
        if (ms <= 0) { clearInterval(bar._cdTimer); bar._cdTimer = null; Settings.invalidate(); this.announce(); return; }
        const d = Math.floor(ms/864e5), h = Math.floor(ms/36e5)%24, m = Math.floor(ms/6e4)%60, sec = Math.floor(ms/1e3)%60;
        cd.textContent = `Ends in ${d?d+'d ':''}${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
      };
      tick(); bar._cdTimer = setInterval(tick, 1000);
    }
  },

  header(){
    const page = document.body.dataset.page || '';
    const mega = `
      <div class="mega" id="megaMenu" aria-label="Watches collections">
        <div class="mega-grid">
          ${COLLECTIONS.map(c=>`<a class="mega-card" href="collection.html?id=${c.id}">
            <img src="${c.img}" alt="${esc(c.name)}" loading="lazy">
            <div><b>${esc(c.name)}</b><small>${esc(c.tag)}</small></div>
          </a>`).join('')}
        </div>
        <a class="mega-promo" href="offers.html">
          <div class="eyebrow">Private Offers</div>
          <b>Codes worth keeping.</b><small>View current privileges →</small>
        </a>
      </div>`;
    const links = NAV.map(([t,h])=>{
      const active = page===h.replace('.html','')?'active':'';
      if(t==='Watches') return `<div class="nav-item"><a href="${h}" class="${active}" aria-haspopup="true">Watches</a>${mega}</div>`;
      return `<a href="${h}" class="${active}">${t}</a>`;
    }).join('');
    document.body.insertAdjacentHTML('afterbegin', `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-head"><div class="head-inner">
      <div style="display:flex;align-items:center;gap:4px">
        <button class="icon-btn menu-btn" id="menuBtn" aria-label="Open menu">${ICONS.menu}</button>
        <nav class="nav-main" aria-label="Main">${links}</nav>
      </div>
      <a class="brand" href="index.html" aria-label="HORLOGE home"><span class="wm">HORLOGE <span>Beyond Time</span></span><small>GENÈVE · EST. 1962</small></a>
      <div class="head-icons">
        <button class="icon-btn theme-toggle" id="themeToggle" type="button" aria-label="Switch to light mode" title="Switch to light mode">${ICONS.sun}</button>
        <button class="icon-btn" id="searchBtn" aria-label="Search">${ICONS.search}</button>
        <a class="icon-btn" href="wishlist.html" aria-label="Wishlist">${ICONS.heart}<span class="count-bubble" id="wishCount" hidden>0</span></a>
        <button class="icon-btn" id="bagBtn" aria-label="Shopping bag">${ICONS.bag}<span class="count-bubble" id="bagCount" hidden>0</span></button>
        <div class="acct-drop">
          <button class="icon-btn" id="acctBtn" aria-label="Account" aria-haspopup="true" aria-expanded="false">${ICONS.user}</button>
          <div class="acct-menu" id="acctMenu" role="menu" hidden></div>
        </div>
      </div>
    </div></header>`);
    const m = document.querySelector('main'); if (m && !m.id) m.id = 'main';
  },

  footer(){
    document.body.insertAdjacentHTML('beforeend', `
    <footer class="site-foot"><div class="wrap">
      <div class="foot-grid">
        <div class="foot-brand">
          <a class="brand" href="index.html"><span class="wm">HORLOGE <span>Beyond Time</span></span><small>GENÈVE · EST. 1962</small></a>
          <p>Precision is not simply measured.<br>It is experienced.</p>
          <div class="socials">
            <a href="#" aria-label="Instagram" data-dead>${ICONS.ig}</a>
            <a href="#" aria-label="X" data-dead>${ICONS.x}</a>
            <a href="#" aria-label="YouTube" data-dead>${ICONS.yt}</a>
            <a href="https://wa.me/919820000000" target="_blank" rel="noopener" aria-label="WhatsApp">${ICONS.wa}</a>
          </div>
        </div>
        <div class="foot-col"><h5>Maison</h5>
          <a href="story.html">Our Story</a><a href="craft.html">Our Craft</a>
          <a href="collections.html">Collections</a><a href="watches.html">All Watches</a><a href="faq.html">FAQ</a>
        </div>
        <div class="foot-col"><h5>Discover</h5>
          <a href="discover.html">Smart Watch Finder</a><a href="occasions.html">Shop by Occasion</a>
          <a href="gift.html">Gift Concierge</a><a href="wrist-guide.html">Wrist Size Guide</a>
          <a href="straps.html">Strap Checker</a><a href="compare.html">Compare Watches</a>
          <a href="new-arrivals.html">New Arrivals</a><a href="stores.html">Our Boutiques</a>
          <a href="quiz.html">Style Quiz</a>
        </div>
        <div class="foot-col"><h5>Client Care</h5>
          <a href="shipping.html">Shipping & Returns</a><a href="returns.html">Return Policy</a>
          <a href="refunds.html">Refund Policy</a><a href="cancellation.html">Cancellation Policy</a>
          <a href="offers.html">Offers</a><a href="contact.html">Contact Us</a>
          <a href="account.html">My Account</a><a href="wishlist.html">Wishlist</a>
          <a href="https://wa.me/919820000000" target="_blank" rel="noopener">WhatsApp Concierge</a>
        </div>
        <div class="foot-col"><h5>Legal</h5>
          <a href="privacy.html">Privacy Policy</a><a href="terms.html">Terms & Conditions</a>
          <a href="cookie-policy.html">Cookie Policy</a>
          <a href="shipping.html">Shipping & Returns</a>
          <p style="margin-top:14px">Mumbai Atelier<br>Ballard Estate, Mumbai 400001<br>concierge@horloge.in</p>
        </div>
      </div>
      <div class="foot-bottom">
        <span>© 2026 HORLOGE Genève. All rights reserved.</span>
        <div class="pay-badges" aria-label="Accepted payment methods"><span>UPI</span><span>Visa</span><span>Mastercard</span><span>RuPay</span><span>Card EMI</span><span>Net Banking</span><span>COD</span></div>
        <div class="links"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="buying-guide.html">Buying Guide</a><a href="care-guide.html">Care Guide</a><a href="quiz.html">Watch Finder</a><span>EN / INR</span></div>
      </div>
    </div></footer>
    <button id="toTop" aria-label="Back to top" hidden>↑</button>`);
    $$('[data-dead]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();toast('Follow <b>@horloge</b> — our social ateliers open soon.');}));
    const tt=$('#toTop');
    addEventListener('scroll',()=>{ tt.hidden=scrollY<600; },{passive:true});
    tt.addEventListener('click',()=>scrollTo({top:0,behavior:'smooth'}));
  },

  searchOverlay(){
    document.body.insertAdjacentHTML('beforeend', `
    <div class="search-overlay" id="searchOverlay" role="dialog" aria-label="Search">
      <button class="search-close" id="searchClose" aria-label="Close search">×</button>
      <div class="search-box">
        <input id="searchInput" type="search" placeholder="Search timepieces…" aria-label="Search timepieces" autocomplete="off">
        <div class="search-tags" id="searchTags"></div>
        <div class="search-results" id="searchResults"></div>
      </div>
    </div>`);
    const ov=$('#searchOverlay'), inp=$('#searchInput'), res=$('#searchResults'), tags=$('#searchTags');
    const POPULAR=['Chronograph','Gold','Moonphase','Limited edition','Dress watch'];
    const renderTags=()=>{
      const recent=DB.read('recentq',[]);
      tags.innerHTML=`<span class="lbl">Popular</span>`+
        POPULAR.map(t=>`<button class="tag-chip" data-q="${esc(t)}">${esc(t)}</button>`).join('')+
        (recent.length?`<span class="lbl" style="margin-top:8px">Recent searches</span>`+
          recent.map(t=>`<button class="tag-chip" data-q="${esc(t)}">${esc(t)}</button>`).join(''):'');
      $$('.tag-chip',tags).forEach(b=>b.addEventListener('click',()=>{ inp.value=b.dataset.q; doSearch(); inp.focus(); }));
    };
    const open=()=>{ov.classList.add('open');document.body.style.overflow='hidden';renderTags();setTimeout(()=>inp.focus(),80);};
    const close=()=>{ov.classList.remove('open');document.body.style.overflow='';};
    $('#searchBtn').addEventListener('click',open);
    $('#searchClose').addEventListener('click',close);
    ov.addEventListener('click',e=>{ if(e.target===ov) close(); });
    const doSearch=()=>{
      const q=inp.value.trim().toLowerCase();
      if(q.length<2){ res.innerHTML=''; return; }
      // remember recent searches
      const rq=DB.read('recentq',[]).filter(x=>x.toLowerCase()!==q);
      rq.unshift(inp.value.trim()); DB.write('recentq',rq.slice(0,6));
      const hits=allProducts().filter(p=>(p.name+' '+collName(p.coll)+' '+(p.tag||'')+' '+(p.specs&&p.specs.Movement||'')+' '+(p.sku||'')).toLowerCase().includes(q)).slice(0,7);
      res.innerHTML = hits.length ? hits.map(p=>`
        <a class="search-hit" href="product.html?id=${p.id}">
          <img src="${p.img}" alt="" loading="lazy"><span class="n">${esc(p.name)}</span>
          <span class="p">${inr(p.price)}</span>
        </a>`).join('') : `<p style="color:var(--faint);padding:20px 6px">No timepieces match “${esc(inp.value.trim())}”.</p>`;
    };
    inp.addEventListener('input',doSearch);
    document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ close(); UI.closeCart(); } });
  },

  cartDrawer(){
    document.body.insertAdjacentHTML('beforeend', `
    <div class="overlay" id="overlay"></div>
    <aside class="drawer" id="cartDrawer" aria-label="Shopping bag" aria-hidden="true">
      <div class="drawer-head"><h3>Your Bag <span id="drawerCount"></span></h3><button class="drawer-close" id="drawerClose" aria-label="Close bag">×</button></div>
      <div class="drawer-items" id="drawerItems"></div>
      <div class="drawer-foot" id="drawerFoot"></div>
    </aside>`);
    $('#bagBtn').addEventListener('click',()=>this.openCart());
    $('#drawerClose').addEventListener('click',()=>this.closeCart());
    $('#overlay').addEventListener('click',()=>{this.closeCart();});
    this.renderCart();
  },

  openCart(){ this.renderCart(); $('#cartDrawer').classList.add('open'); $('#cartDrawer').setAttribute('aria-hidden','false'); $('#overlay').classList.add('open'); document.body.style.overflow='hidden'; },
  closeCart(){ const d=$('#cartDrawer'); if(!d||!d.classList.contains('open')) return; d.classList.remove('open'); d.setAttribute('aria-hidden','true'); $('#overlay').classList.remove('open'); document.body.style.overflow=''; },

  renderCart(){
    const itemsEl=$('#drawerItems'), footEl=$('#drawerFoot'); if(!itemsEl) return;
    const cart=Store.cart, n=Cart.count(), sub=Cart.subtotal();
    $('#drawerCount').textContent = n?`(${n})`:'';
    if(!cart.length){
      itemsEl.innerHTML=`<div class="empty-state"><div class="big">◌</div><h3>Your bag is empty.</h3><p>Time, waiting to be chosen.</p><button class="btn btn-ghost btn-sm" id="emptyShop">Explore the collection</button></div>`;
      footEl.innerHTML='';
      const b=$('#emptyShop'); if(b) b.addEventListener('click',()=>{this.closeCart();location.href='watches.html';});
    } else {
      itemsEl.innerHTML=cart.map(x=>{ const p=getProduct(x.id); if(!p) return '';
        return `<div class="cart-line">
          <a href="product.html?id=${p.id}"><img src="${p.img}" alt="${esc(p.name)}"></a>
          <div><h4>${esc(p.name)}</h4><div class="lm">${esc(x.variant||p.tag||'')}${p.variants?` <button class="line-edit" data-edit="${esc(x.key)}">Edit</button>`:''}</div><div class="lp">${inr(p.price)}</div>
            <div class="qty-ctl"><button data-cq="-1" data-key="${esc(x.key)}" aria-label="Decrease">−</button><span>${x.qty}</span><button data-cq="1" data-key="${esc(x.key)}" aria-label="Increase">+</button></div>
          </div>
          <button class="line-rm" data-rm="${esc(x.key)}" aria-label="Remove">×</button>
        </div>`; }).join('');
      const rem=Math.max(0,FREE_SHIP-sub);
      footEl.innerHTML=`
        <div class="ship-meter">${rem?`Add <b style="color:var(--gold-2)">${inr(rem)}</b> more for complimentary insured shipping.`:`Complimentary insured shipping unlocked.`}<div class="track"><span class="fill" style="width:${Math.min(100,sub/FREE_SHIP*100)}%"></span></div></div>
        <div class="subtotal-row"><span>Subtotal</span><strong>${inr(sub)}</strong></div>
        <p class="drawer-note">Shipping, insurance & taxes calculated at checkout.</p>
        <a class="btn btn-gold btn-block" href="checkout.html">Proceed to Checkout <span class="arr">→</span></a>
        <div style="text-align:center;margin-top:14px"><button class="link-u" id="continueBtn">Continue shopping</button></div>`;
      $('#continueBtn').addEventListener('click',()=>this.closeCart());
    }
    $$('#drawerItems [data-cq]').forEach(b=>b.addEventListener('click',()=>Cart.setQty(b.dataset.key, (Store.cart.find(x=>x.key===b.dataset.key)||{qty:0}).qty + Number(b.dataset.cq))));
    $$('#drawerItems [data-rm]').forEach(b=>b.addEventListener('click',()=>Cart.remove(b.dataset.rm)));
    $$('#drawerItems [data-edit]').forEach(b=>b.addEventListener('click',()=>{ this.closeCart(); this.variantPicker(b.dataset.edit); }));
    this.updateCounts();
  },

  mobileNav(){
    const links=NAV.map(([t,h],i)=>`<a href="${h}"><span>0${i+1}</span>${t}</a>`).join('');
    document.body.insertAdjacentHTML('beforeend',`<nav class="mobile-nav" id="mobileNav" aria-label="Mobile">${links}<a href="account.html"><span>0${NAV.length+1}</span>Account</a></nav>`);
    $('#menuBtn').addEventListener('click',()=>{ $('#mobileNav').classList.add('open'); $('#overlay').classList.add('open'); });
    $('#overlay').addEventListener('click',()=> $('#mobileNav').classList.remove('open'));
    $$('#mobileNav a').forEach(a=>a.addEventListener('click',()=>$('#mobileNav').classList.remove('open')));
  },

  updateCounts(){
    const bc=$('#bagCount'), wc=$('#wishCount');
    const n=Cart.count(), w=Store.wishlist.length;
    if(bc){ bc.textContent=n; bc.hidden=!n; }
    if(wc){ wc.textContent=w; wc.hidden=!w; }
    this.renderAcctMenu();
  },

  /* Account dropdown menu (header) */
  renderAcctMenu(){
    const menu = $('#acctMenu'); if(!menu) return;
    const u = Api.user || Store.user;
    if (u) {
      const name = esc((u.name||'').split(' ')[0] || 'Client');
      menu.innerHTML = `
        <div class="am-head"><b>Welcome, ${name}!</b><span>Enjoy your personalized experience.</span></div>
        <a href="account.html" role="menuitem">My Account</a>
        <a href="account.html#orders" role="menuitem">Track Order</a>
        <a href="wishlist.html" role="menuitem">Wishlist</a>
        <a href="contact.html" role="menuitem">Help & Contact</a>
        <a href="faq.html" role="menuitem">FAQ</a>
        <a href="#" id="amLogout" role="menuitem">Sign Out</a>`;
      const lo = $('#amLogout');
      if (lo) lo.addEventListener('click', async e => {
        e.preventDefault();
        try { if (Api.on) await Api.post('/auth/logout'); } catch {}
        try { Object.keys(localStorage).filter(k=>k.startsWith('horloge:')).forEach(k=>localStorage.removeItem(k)); } catch {}
        location.href = 'index.html';
      });
    } else {
      menu.innerHTML = `
        <div class="am-head"><b>Welcome!</b><span>Enjoy a personalized timekeeping experience.</span></div>
        <a href="login.html" class="am-cta" role="menuitem">Login / Signup</a>
        <a href="wishlist.html" role="menuitem">Wishlist</a>
        <a href="contact.html" role="menuitem">Help & Contact</a>
        <a href="faq.html" role="menuitem">FAQ</a>`;
    }
  },

  bindAcctMenu(){
    const btn = $('#acctBtn'), menu = $('#acctMenu');
    if (!btn || !menu) return;
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded','false'); };
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = menu.hidden;
      if (open) { this.renderAcctMenu(); menu.hidden = false; btn.setAttribute('aria-expanded','true'); }
      else close();
    });
    document.addEventListener('click', e => { if (!e.target.closest('.acct-drop')) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  },

  syncHearts(){ $$('.wish-btn').forEach(b=>b.classList.toggle('on', Wish.has(b.dataset.wish))); },

  productCard(p, i){
    const wished = Wish.has(p.id);
    const st = p.stock==null ? 99 : p.stock;
    const stockTxt = st<=0 ? 'Unavailable' : (st<=5 ? `Only ${st} left` : 'In stock');
    const stockCls = st<=0 ? 'out' : (st<=5 ? 'low' : 'in');
    const disc = p.mrp>p.price ? Math.round((1-p.price/p.mrp)*100) : 0;
    const bs = Store.isBestSeller(p.id) && !/bestseller/i.test(p.badge||'');
    const ss = srcset(p.img), ss2 = p.img2?srcset(p.img2):'';
    return `<article class="p-card" style="animation-delay:${(i||0)*45}ms">
      <div class="p-media" data-goto="product.html?id=${p.id}">
        <img src="${p.img}"${ss?` srcset="${ss}" sizes="(max-width:640px) 46vw, (max-width:1024px) 30vw, 23vw"`:''} alt="${esc(p.name)}" loading="lazy">
        ${p.img2?`<img class="img-alt" src="${p.img2}"${ss2?` srcset="${ss2}" sizes="(max-width:640px) 46vw, (max-width:1024px) 30vw, 23vw"`:''} alt="" loading="lazy">`:''}
        ${p.badge?`<span class="p-badge${/^(new|best seller)$/i.test(p.badge)?' flag':''}">${/^(new)$/i.test(p.badge)?'New Arrival':esc(p.badge)}</span>`:''}
        ${bs?`<span class="p-badge flag">Bestseller</span>`:''}
        ${disc?`<span class="p-badge off">−${disc}%</span>`:''}
        <button class="wish-btn ${wished?'on':''}" data-wish="${p.id}" aria-label="Toggle wishlist">${ICONS.heart}</button>
        <button class="quick-btn" data-quick="${p.id}">Quick View</button>
      </div>
      <div class="p-info">
        <div class="coll">${esc(collName(p.coll))}</div>
        <h3 class="p-name"><a href="product.html?id=${p.id}">${esc(p.name)}</a></h3>
        <div class="p-meta">${esc(p.tag||'')}</div>
        <div class="p-rate"><span class="stars">${this._stars(p.rating||0)}</span><span class="p-stock ${stockCls}">${stockTxt}</span></div>
        <div class="p-price">${p.mrp?`<s>${inr(p.mrp)}</s>`:''}${inr(p.price)}</div>
        ${Store.boughtWeek[p.id]?`<div class="p-bought">${Store.boughtWeek[p.id]} ${Store.boughtWeek[p.id]===1?'person':'people'} bought this week</div>`:''}
        <button class="cmp-link ${Compare.has(p.id)?'on':''}" data-compare="${p.id}">${Compare.has(p.id)?'✓ In compare':'⇄ Compare'}</button>
      </div>
    </article>`;
  },

  _stars(n){
    let s='';
    for(let i=1;i<=5;i++) s+=`<span class="${i<=Math.round(n||0)?'':'off'}">★</span>`;
    return s;
  },

  bindCardEvents(root){
    const r = root || document;
    $$('.wish-btn', r).forEach(b=>{ if(b._w) return; b._w=1; b.addEventListener('click',e=>{e.stopPropagation();Wish.toggle(b.dataset.wish);}); });
    $$('[data-goto]', r).forEach(el=>{ if(el._g) return; el._g=1; el.addEventListener('click',e=>{ if(e.target.closest('.wish-btn,.quick-btn')) return; location.href=el.dataset.goto; }); });
    $$('[data-quick]', r).forEach(b=>{ if(b._q) return; b._q=1; b.addEventListener('click',e=>{e.stopPropagation();this.quickView(b.dataset.quick);}); });
    $$('[data-compare]', r).forEach(b=>{ if(b._c) return; b._c=1; b.addEventListener('click',e=>{e.stopPropagation();Compare.toggle(b.dataset.compare);}); });
    this.tilt(r);
  },

  // compare tray — fixed bottom bar, appears when 1+ watches are queued
  renderCompareTray(){
    let tray=$('#compareTray');
    const ids=Compare.ids;
    if(!ids.length){ if(tray) tray.remove(); return; }
    if(!tray){
      tray=document.createElement('div'); tray.id='compareTray';
      document.body.appendChild(tray);
    }
    tray.innerHTML=`
      <div class="ct-items">${ids.map(id=>{ const p=getProduct(id); if(!p) return '';
        return `<span class="ct-item"><img src="${p.img}" alt=""><b>${esc(p.name)}</b><button data-uncompare="${id}" aria-label="Remove ${esc(p.name)}">×</button></span>`; }).join('')}</div>
      <div class="ct-actions"><span class="ct-count">${ids.length}/${Compare.MAX}</span>
        <a class="btn btn-gold btn-sm" href="compare.html">Compare now</a>
        <button class="ct-clear" id="ctClear">Clear</button></div>`;
    tray.querySelectorAll('[data-uncompare]').forEach(b=>b.addEventListener('click',()=>Compare.toggle(b.dataset.uncompare)));
    tray.querySelector('#ctClear').addEventListener('click',()=>Compare.clear());
  },

  // subtle 3D tilt on cards — hover-capable pointers only, respects reduced motion
  tilt(root){
    if(!window.matchMedia || !matchMedia('(hover:hover)').matches) return;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = root || document;
    $$('.p-card, .coll-card', r).forEach(el=>{
      if(el._tilt) return; el._tilt = 1;
      el.addEventListener('pointermove', e=>{
        const b = el.getBoundingClientRect();
        const px = (e.clientX-b.left)/b.width - 0.5, py = (e.clientY-b.top)/b.height - 0.5;
        el.style.transform = `perspective(900px) rotateX(${(-py*5).toFixed(2)}deg) rotateY(${(px*7).toFixed(2)}deg) translateY(-4px)`;
      });
      el.addEventListener('pointerleave', ()=>{ el.style.transform=''; });
    });
  },

  quickView(id){
    const p=getProduct(id); if(!p) return;
    $('.modal')?.remove();
    document.body.insertAdjacentHTML('beforeend',`
    <div class="modal" id="qvModal" role="dialog" aria-label="Quick view">
      <div class="modal-card">
        <button class="modal-x" id="qvX" aria-label="Close">×</button>
        <div class="m-img"><img src="${p.img}" alt="${esc(p.name)}"></div>
        <div class="m-body">
          <div class="eyebrow">${esc(collName(p.coll))}</div>
          <h2 style="font-family:var(--serif);font-size:34px;font-weight:500;margin:14px 0 6px">${esc(p.name)}</h2>
          <div style="color:var(--faint);font-size:12px;margin-bottom:14px">${esc(p.tag||'')}</div>
          <div class="p-price" style="font-size:20px">${p.mrp?`<s>${inr(p.mrp)}</s>`:''}${inr(p.price)}</div>
          <p style="color:var(--muted);font-size:13.5px;margin:18px 0 26px">${esc(p.desc)}</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap">
            <button class="btn btn-gold btn-sm" id="qvAdd">Add to Bag</button>
            <a class="btn btn-ghost btn-sm" href="product.html?id=${p.id}">Full Details</a>
          </div>
          <p style="font-size:11px;color:var(--faint);margin-top:20px">Complimentary insured shipping · 14-day returns · ${esc(p.specs.Warranty||'5-year warranty')}</p>
        </div>
      </div>
    </div>`);
    const m=$('#qvModal');
    requestAnimationFrame(()=>m.classList.add('open'));
    document.body.style.overflow='hidden';
    const close=()=>{m.classList.remove('open');document.body.style.overflow='';setTimeout(()=>m.remove(),300);};
    $('#qvX').addEventListener('click',close);
    m.addEventListener('click',e=>{ if(e.target===m) close(); });
    trapFocus(m, close);
    $('#qvX').focus();
    $('#qvAdd').addEventListener('click',()=>{ Cart.add(p.id,1); close(); this.openCart(); });
  },

  /* variant picker modal — change dial/strap on a cart line */
  variantPicker(lineKey, onDone){
    const line=Store.cart.find(x=>x.key===lineKey); if(!line) return;
    const p=getProduct(line.id); if(!p||!p.variants) { toast('No alternate variants for this reference.'); return; }
    const [curD,curS]=(line.variant||' / ').split(' / ');
    $('.modal')?.remove();
    const dials=p.variants.dials||[], straps=p.variants.straps||[];
    document.body.insertAdjacentHTML('beforeend',`
    <div class="modal" id="vpModal" role="dialog" aria-label="Change variant">
      <div class="modal-card" style="grid-template-columns:1fr;max-width:480px">
        <button class="modal-x" id="vpX" aria-label="Close">×</button>
        <div style="padding:40px 36px">
          <div class="eyebrow">Change Variant</div>
          <h2 style="font-family:var(--serif);font-size:28px;font-weight:500;margin:12px 0 24px">${esc(p.name)}</h2>
          <div class="vp-group"><div class="fd-label">Dial</div><div class="vp-opts" id="vpDials">
            ${dials.map((d,i)=>`<button class="swatch${d.n===curD?' active':''}" style="background:${d.c}" data-n="${esc(d.n)}" aria-label="${esc(d.n)}" title="${esc(d.n)}"></button>`).join('')}
          </div><div class="vp-name" id="vpDialName">${esc(curD||(dials[0]&&dials[0].n)||'')}</div></div>
          <div class="vp-group"><div class="fd-label">Strap</div><div class="vp-opts" id="vpStraps">
            ${straps.map((s,i)=>`<button class="strap-opt${s.n===curS?' active':''}" data-n="${esc(s.n)}">${esc(s.n)}</button>`).join('')}
          </div></div>
          <button class="btn btn-gold btn-sm btn-block" id="vpSave" style="margin-top:8px">Update variant</button>
        </div>
      </div>
    </div>`);
    const m=$('#vpModal');
    requestAnimationFrame(()=>m.classList.add('open'));
    document.body.style.overflow='hidden';
    const close=()=>{m.classList.remove('open');document.body.style.overflow='';setTimeout(()=>m.remove(),300);};
    $('#vpX').addEventListener('click',close);
    m.addEventListener('click',e=>{ if(e.target===m) close(); });
    let dN=curD||(dials[0]&&dials[0].n)||'', sN=curS||(straps[0]&&straps[0].n)||'';
    m.querySelectorAll('#vpDials .swatch').forEach(b=>b.addEventListener('click',()=>{
      m.querySelectorAll('#vpDials .swatch').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      dN=b.dataset.n; $('#vpDialName').textContent=dN;
    }));
    m.querySelectorAll('#vpStraps .strap-opt').forEach(b=>b.addEventListener('click',()=>{
      m.querySelectorAll('#vpStraps .strap-opt').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      sN=b.dataset.n;
    }));
    $('#vpSave').addEventListener('click',()=>{ Cart.setVariant(lineKey, `${dN} / ${sN}`); close(); if(onDone) setTimeout(onDone,350); });
  },

  newsletter(form){    form.addEventListener('submit',async e=>{
      e.preventDefault();
      const input=form.querySelector('input[type=email]');
      const msg=form.parentElement.querySelector('.form-msg') || form.nextElementSibling;
      const v=(input.value||'').trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)){ this.say(msg,'Please enter a valid email address.',false); return; }
      try {
        if (Api.on) await Api.post('/shop/newsletter', { email: v });
        else { const list=DB.read('newsletter',[]); if(!list.includes(v)) { list.push(v); DB.write('newsletter',list); } }
        input.value='';
        this.say(msg,'Welcome to the maison. Your first letter arrives soon.',true);
      } catch (err) { this.say(msg, err.message, false); }
    });
  },
  say(msgEl, text, ok){
    if(!msgEl) { toast(text); return; }
    msgEl.textContent=text; msgEl.className='form-msg '+(ok?'ok':'err');
  },

  accordions(){
    $$('.acc-item').forEach(item=>{
      const head=$('.acc-head',item), body=$('.acc-body',item);
      if(!head||!body||head._a) return; head._a=1;
      head.addEventListener('click',()=>{
        const open=item.classList.contains('open');
        $$('.acc-item.open', item.parentElement).forEach(o=>{o.classList.remove('open');$('.acc-body',o).style.maxHeight=null;});
        if(!open){ item.classList.add('open'); body.style.maxHeight=body.scrollHeight+'px'; }
      });
    });
  },

  reveal(){
    const els=$$('.reveal');
    if(!('IntersectionObserver' in window)){ els.forEach(e=>e.classList.add('in')); return; }
    const io=new IntersectionObserver(es=>es.forEach(e=>{ if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target);} }),{threshold:.12});
    els.forEach(e=>io.observe(e));
  },

  bindGlobal(){
    document.addEventListener('click',e=>{
      if(e.target.closest('#mobileNav.open')||e.target.closest('#menuBtn')) return;
    });
  }
};

/* field validation helper */
function validateForm(form){
  let ok=true;
  $$('[data-req]',form).forEach(inp=>{
    const wrap=inp.closest('.field'); if(!wrap) return;
    const v=(inp.value||'').trim();
    let valid=v.length>0;
    const rule=inp.dataset.req;
    if(valid&&rule==='email') valid=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    if(valid&&rule==='phone') valid=/^[+\d][\d\s\-()]{6,}$/.test(v);
    if(valid&&rule==='pin') valid=/^\d{6}$/.test(v);
    if(valid&&rule==='min6') valid=v.length>=6;
    if(valid&&rule==='min8') valid=v.length>=8;
    wrap.classList.toggle('error',!valid);
    if(!valid) ok=false;
  });
  return ok;
}

document.addEventListener('DOMContentLoaded',()=>UI.mount());
