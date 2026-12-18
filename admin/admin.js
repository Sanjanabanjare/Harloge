// HORLOGE Admin Console — separate admin interface.
// Talks to the same backend API (/api/admin/*) as the storefront admin page,
// but with its own layout, navigation and sections.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  let productCache = (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).map(p => ({...p}));
  const allProducts = () => productCache;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const api = async (path, opts) => {
    const res = await fetch('/api/admin' + path, { credentials: 'include', ...(opts || {}) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'Request failed.');
    return j;
  };
  const toast = (m) => { const t = document.createElement('div'); t.textContent = m; t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#c9a86a;color:#111;padding:12px 22px;border-radius:8px;font-weight:700;z-index:999;box-shadow:0 8px 30px rgba(0,0,0,.4)'; document.body.appendChild(t); setTimeout(() => t.remove(), 3200); };

  // ---- auth gate ----
  async function boot() {
    try {
      const me = await fetch('/api/auth/me', { credentials: 'include' }).then((r) => r.json());
      if (!me.user || (me.user.role !== 'admin' && me.user.role !== 'manager')) throw new Error('not admin');
      $('#adminLogin').style.display = 'none';
      $('#adminApp').style.display = 'block';
      loadDashboard();
    } catch (e) {
      $('#adminLogin').style.display = 'block';
      $('#adminApp').style.display = 'none';
    }
  }
  $('#alBtn').addEventListener('click', async () => {
    const email = $('#alEmail').value.trim(), password = $('#alPass').value;
    $('#alErr').textContent = '';
    try {
      const j = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email, password }) }).then((r) => r.json());
      if (!j.ok) throw new Error(j.error || 'Login failed.');
      if (j.user.role !== 'admin' && j.user.role !== 'manager') throw new Error('This account is not an admin.');
      boot();
    } catch (e) { $('#alErr').textContent = e.message; }
  });

  // ---- navigation ----
  $('#adminNav').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sec]'); if (!btn) return;
    document.querySelectorAll('#adminNav button[data-sec]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.admin-section').forEach((s) => s.classList.remove('active'));
    $('#sec-' + btn.dataset.sec).classList.add('active');
    ({ dashboard: loadDashboard, orders: loadOrders, products: loadProducts, inventory: loadInventory, categories: loadCategories, brands: loadBrands, customers: loadCustomers, payments: loadPayments, returns: loadReturns, coupons: loadCoupons, analytics: loadAnalytics, appointments: loadAppointments })[btn.dataset.sec]?.();
  });
  $('#adminLogout').addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {}); location.reload(); });
  $('#backToStore').addEventListener('click', () => { location.href = '../index.html'; });

  // ---- dashboard ----
  async function loadDashboard() {
    try {
      const [s, orders, products] = await Promise.all([api('/stats'), api('/orders'), api('/products')]);
      productCache = products.products || [];
      const st = s.stats;
      $('#statGrid').innerHTML = [
        ['Total Revenue', inr(st.revenue)],
        ['Total Orders', st.orders],
        ['Customers', st.customers],
        ['Pending Orders', st.pending],
      ].map(([l, v]) => `<div class="stat-card"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
      $('#dashOrders').innerHTML = orders.orders.slice(0, 5).map((o) =>
        `<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #2a2a2e"><span><b>${esc(o.id)}</b> · ${esc(o.email)}</span><span>${inr(o.grand)} · <span class="badge gold">${esc(o.status)}</span></span></div>`).join('') || '<p style="color:#888">No orders yet.</p>';
      const low = allProducts().filter((p) => p.stock <= 5);
      $('#dashLowStock').innerHTML = low.length ? low.map((p) =>
        `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #2a2a2e"><span>${esc(p.name)}</span><span class="badge red">${p.stock} left</span></div>`).join('') : '<p style="color:#888">All stock levels healthy.</p>';
    } catch (e) { $('#statGrid').innerHTML = '<p style="color:#ff8080">Could not load stats.</p>'; }
  }

  // ---- orders ----
  async function loadOrders() {
    const box = $('#ordersTable'); box.innerHTML = 'Loading…';
    try {
      const j = await api('/orders');
      const q = ($('#orderSearch').value || '').toLowerCase();
      const rows = j.orders.filter((o) => !q || o.id.toLowerCase().includes(q) || o.email.toLowerCase().includes(q));
      box.innerHTML = `<table class="admin-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Action</th></tr></thead><tbody>${
        rows.map((o) => `<tr><td><b>${esc(o.id)}</b><br><small style="color:#888">${new Date(o.created_at + 'Z').toLocaleDateString('en-IN')}</small></td>
          <td>${esc(o.name)}<br><small style="color:#888">${esc(o.email)}</small></td>
          <td>${(Array.isArray(o.items) ? o.items : JSON.parse(o.items || '[]')).map((i) => esc(i.name) + ' ×' + i.qty).join('<br>')}</td>
          <td>${inr(o.grand)}</td><td><span class="badge gold">${esc(o.status)}</span></td>
          <td><select data-order-status="${esc(o.id)}" style="background:#111113;color:#f5f1e8;border:1px solid #3a3a3e;border-radius:6px;padding:6px">${
            ['Pending', 'Confirmed', 'Preparing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled', 'Refunded'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`;
      box.querySelectorAll('[data-order-status]').forEach((sel) => sel.addEventListener('change', async () => {
        try { await api(`/orders/${sel.dataset.orderStatus}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: sel.value }) }); toast('Order updated.'); } catch (e) { toast(e.message); loadOrders(); }
      }));
    } catch (e) { box.innerHTML = '<p style="color:#ff8080">' + esc(e.message) + '</p>'; }
  }
  $('#orderSearch').addEventListener('input', loadOrders);

  // ---- products ----
  async function loadProducts() {
    const box = $('#productsTable');
    const q = ($('#prodSearch').value || '').toLowerCase();
    let rows;
    try { const j = await api('/products'); productCache = j.products || []; rows = allProducts().filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.includes(q)); } catch (e) { box.innerHTML = '<p style="color:#ff8080">' + esc(e.message) + '</p>'; return; }
    box.innerHTML = `<table class="admin-table"><thead><tr><th>Watch</th><th>Collection</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead><tbody>${
      rows.map((p) => `<tr><td><b>${esc(p.name)}</b><br><small style="color:#888">${esc(p.id)}</small></td>
        <td>${esc(p.collection || p.coll || '')}</td><td>${inr(p.price)}</td><td>${p.stock <= 5 ? `<span class="badge red">${p.stock}</span>` : p.stock}</td>
        <td><div class="admin-actions"><button class="btn-sm" data-edit-prod="${esc(p.id)}">Edit</button><button class="btn-sm danger" data-del-prod="${esc(p.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table>`;
    box.querySelectorAll('[data-edit-prod]').forEach((b) => b.addEventListener('click', () => showProductForm(b.dataset.editProd)));
    box.querySelectorAll('[data-del-prod]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this watch? This hides it from the storefront.')) return;
      try { await api(`/products/${b.dataset.delProd}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) }); toast('Watch removed.'); loadProducts(); } catch (e) { toast(e.message); }
    }));
  }
  $('#prodSearch').addEventListener('input', loadProducts);
  $('#newProductBtn').addEventListener('click', () => showProductForm(null));
  function showProductForm(id) {
    const p = id ? allProducts().find((x) => x.id === id) : null;
    const box = $('#productForm'); box.style.display = 'block';
    box.innerHTML = `<div class="admin-form"><h3 style="margin:0 0 8px">${p ? 'Edit Watch' : 'Add Watch'}</h3>
      <label>Name</label><input id="pfName" value="${esc(p?.name || '')}">
      <label>SKU${p ? '' : ' (required)'}</label><input id="pfSku" value="${esc(p?.sku || '')}">
      <div class="row"><div><label>Price (₹)</label><input id="pfPrice" type="number" value="${p?.price || ''}"></div>
      <div><label>Stock</label><input id="pfStock" type="number" value="${p?.stock || 0}"></div></div>
      <label>Collection</label><input id="pfColl" value="${esc(p?.collection || p?.coll || '')}">
      <label>Description</label><textarea id="pfDesc" rows="3">${esc(p?.desc || '')}</textarea>
      <div style="display:flex;gap:8px;margin-top:20px"><button class="btn-sm gold" id="pfSave">Save</button><button class="btn-sm" id="pfCancel">Cancel</button></div></div>`;
    $('#pfCancel').addEventListener('click', () => { box.style.display = 'none'; });
    $('#pfSave').addEventListener('click', async () => {
      try {
        await api(`/products/${id || 'custom-' + $('#pfName').value.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('#pfName').value, price: Number($('#pfPrice').value), stock: Number($('#pfStock').value), coll: $('#pfColl').value, desc: $('#pfDesc').value, sku: $('#pfSku').value }) });
        toast('Watch saved.'); box.style.display = 'none'; loadProducts();
      } catch (e) { toast(e.message); }
    });
  }

  // ---- inventory ----
  async function loadInventory() {
    try {
      const [prods, moves] = await Promise.all([api('/products'), api('/stock-movements')]);
      productCache = prods.products || [];
      $('#inventoryTable').innerHTML = `<table class="admin-table"><thead><tr><th>Watch</th><th>Stock</th><th>Status</th><th>Adjust</th></tr></thead><tbody>${
        prods.products.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${p.stock}</td>
          <td>${p.stock === 0 ? '<span class="badge red">Out of stock</span>' : p.stock <= 5 ? '<span class="badge gold">Low stock</span>' : '<span class="badge green">In stock</span>'}</td>
          <td><div class="admin-actions"><input type="number" data-stock="${esc(p.id)}" value="${p.stock}" style="width:80px;background:#111113;color:#f5f1e8;border:1px solid #3a3a3e;border-radius:6px;padding:6px"><button class="btn-sm" data-save-stock="${esc(p.id)}">Update</button></div></td></tr>`).join('')}</tbody></table>`;
      $('#inventoryTable').querySelectorAll('[data-save-stock]').forEach((b) => b.addEventListener('click', async () => {
        const inp = document.querySelector(`[data-stock="${b.dataset.saveStock}"]`);
        try { await api(`/products/${b.dataset.saveStock}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stock: Number(inp.value) }) }); toast('Stock updated.'); loadInventory(); } catch (e) { toast(e.message); }
      }));
      $('#stockMoves').innerHTML = moves.movements.slice(0, 10).map((m) =>
        `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #2a2a2e"><span>${esc(m.product_id)} · ${esc(m.reason)}</span><span style="color:${m.change < 0 ? '#ff8080' : '#5fdc9a'}">${m.change > 0 ? '+' : ''}${m.change}</span></div>`).join('') || '<p style="color:#888">No movements yet.</p>';
    } catch (e) { $('#inventoryTable').innerHTML = '<p style="color:#ff8080">' + esc(e.message) + '</p>'; }
  }

  // ---- categories & brands ----
  function crudTable(rows, kind, onEdit) {
    return `<table class="admin-table"><thead><tr><th>Name</th><th>Slug</th><th>Description</th><th>Actions</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.slug)}</td><td>${esc(r.description || '')}</td>
        <td><div class="admin-actions"><button class="btn-sm" data-edit-${kind}="${esc(r.id)}">Edit</button><button class="btn-sm danger" data-del-${kind}="${esc(r.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table>`;
  }
  async function loadCategories() {
    const j = await api('/categories');
    $('#categoriesTable').innerHTML = crudTable(j.categories, 'cat');
    $('#categoriesTable').querySelectorAll('[data-edit-cat]').forEach((b) => b.addEventListener('click', () => showCatBrandForm('categories', j.categories.find((c) => c.id === b.dataset.editCat))));
    $('#categoriesTable').querySelectorAll('[data-del-cat]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this category?')) return;
      try { await api(`/categories/${b.dataset.delCat}`, { method: 'DELETE' }); toast('Category deleted.'); loadCategories(); } catch (e) { toast(e.message); }
    }));
  }
  async function loadBrands() {
    const j = await api('/brands');
    $('#brandsTable').innerHTML = crudTable(j.brands, 'brand');
    $('#brandsTable').querySelectorAll('[data-edit-brand]').forEach((b) => b.addEventListener('click', () => showCatBrandForm('brands', j.brands.find((x) => x.id === b.dataset.editBrand))));
    $('#brandsTable').querySelectorAll('[data-del-brand]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this brand?')) return;
      try { await api(`/brands/${b.dataset.delBrand}`, { method: 'DELETE' }); toast('Brand deleted.'); loadBrands(); } catch (e) { toast(e.message); }
    }));
  }
  function showCatBrandForm(kind, item) {
    const isCat = kind === 'categories';
    const box = isCat ? $('#catForm') : $('#brandForm');
    box.style.display = 'block';
    box.innerHTML = `<div class="admin-form"><h3 style="margin:0 0 8px">${item ? 'Edit' : 'Add'} ${isCat ? 'Category' : 'Brand'}</h3>
      <label>Name</label><input id="cbName" value="${esc(item?.name || '')}">
      <label>Description</label><textarea id="cbDesc" rows="2">${esc(item?.description || '')}</textarea>
      <div style="display:flex;gap:8px;margin-top:20px"><button class="btn-sm gold" id="cbSave">Save</button><button class="btn-sm" id="cbCancel">Cancel</button></div></div>`;
    $('#cbCancel').addEventListener('click', () => { box.style.display = 'none'; });
    $('#cbSave').addEventListener('click', async () => {
      try {
        const body = JSON.stringify({ name: $('#cbName').value, description: $('#cbDesc').value });
        if (item) await api(`/${kind}/${item.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
        else await api(`/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        toast('Saved.'); box.style.display = 'none'; isCat ? loadCategories() : loadBrands();
      } catch (e) { toast(e.message); }
    });
  }
  $('#newCatBtn').addEventListener('click', () => showCatBrandForm('categories', null));
  $('#newBrandBtn').addEventListener('click', () => showCatBrandForm('brands', null));

  // ---- customers ----
  async function loadCustomers() {
    const j = await api('/customers');
    $('#customersTable').innerHTML = `<table class="admin-table"><thead><tr><th>Customer</th><th>Email</th><th>Role</th><th>Orders</th><th>Verified</th><th>Joined</th></tr></thead><tbody>${
      j.customers.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.email)}</td><td>${esc(c.role)}</td><td>${c.orders || 0}</td><td>${c.email_verified ? '<span class="badge green">Yes</span>' : '<span class="badge grey">No</span>'}</td><td>${new Date(c.created_at + 'Z').toLocaleDateString('en-IN')}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---- payments ----
  async function loadPayments() {
    const j = await api('/payments');
    $('#paymentsTable').innerHTML = `<table class="admin-table"><thead><tr><th>Date</th><th>Order</th><th>Customer</th><th>Method</th><th>Amount</th><th>Status</th></tr></thead><tbody>${
      j.payments.map((p) => `<tr><td>${new Date(p.created_at + 'Z').toLocaleDateString('en-IN')}</td><td>${esc(p.order_id)}</td><td>${esc(p.customer_email || '')}</td><td>${esc(p.method || p.provider)}</td><td>${inr(p.amount)}</td><td>${p.status === 'success' ? '<span class="badge green">Paid</span>' : p.status === 'failed' ? '<span class="badge red">Failed</span>' : `<span class="badge gold">${esc(p.status)}</span>`}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---- returns ----
  async function loadReturns() {
    const j = await api('/returns');
    $('#returnsTable').innerHTML = `<table class="admin-table"><thead><tr><th>Order</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead><tbody>${
      j.returns.map((r) => `<tr><td><b>${esc(r.order_id)}</b></td><td>${esc(r.reason || '')}</td><td><span class="badge gold">${esc(r.status)}</span></td>
        <td><div class="admin-actions"><button class="btn-sm" data-ret-approve="${esc(r.id)}">Approve</button><button class="btn-sm danger" data-ret-reject="${esc(r.id)}">Reject</button></div></td></tr>`).join('')}</tbody></table>` || '<p style="color:#888">No return requests.</p>';
    $('#returnsTable').querySelectorAll('[data-ret-approve]').forEach((b) => b.addEventListener('click', async () => { await api(`/returns/${b.dataset.retApprove}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Approved' }) }); toast('Return approved.'); loadReturns(); }));
    $('#returnsTable').querySelectorAll('[data-ret-reject]').forEach((b) => b.addEventListener('click', async () => { await api(`/returns/${b.dataset.retReject}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Rejected' }) }); toast('Return rejected.'); loadReturns(); }));
  }

  // ---- coupons ----
  async function loadCoupons() {
    const j = await api('/coupons');
    $('#couponsTable').innerHTML = `<table class="admin-table"><thead><tr><th>Code</th><th>Type</th><th>Value</th><th>Min Order</th><th>Description</th><th>Actions</th></tr></thead><tbody>${
      j.coupons.map((c) => `<tr><td><b>${esc(c.code)}</b></td><td>${esc(c.type)}</td><td>${c.type === 'pct' ? c.value + '%' : inr(c.value)}</td><td>${inr(c.min)}</td><td>${esc(c.description || '')}</td><td><button class="btn-sm danger" data-del-coupon="${esc(c.code)}">Delete</button></td></tr>`).join('')}</tbody></table>`;
    $('#couponsTable').querySelectorAll('[data-del-coupon]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete coupon ' + b.dataset.delCoupon + '?')) return;
      await api(`/coupons/${b.dataset.delCoupon}`, { method: 'DELETE' }); toast('Coupon deleted.'); loadCoupons();
    }));
  }
  $('#newCouponBtn').addEventListener('click', () => {
    const box = $('#couponForm'); box.style.display = 'block';
    box.innerHTML = `<div class="admin-form"><h3 style="margin:0 0 8px">Create Coupon</h3>
      <div class="row"><div><label>Code</label><input id="cpCode" placeholder="SUMMER20"></div><div><label>Type</label><select id="cpType"><option value="pct">Percentage</option><option value="flat">Flat ₹</option></select></div></div>
      <div class="row"><div><label>Value</label><input id="cpValue" type="number" value="10"></div><div><label>Min Order (₹)</label><input id="cpMin" type="number" value="0"></div></div>
      <label>Description</label><input id="cpDesc" placeholder="20% off summer sale">
      <div style="display:flex;gap:8px;margin-top:20px"><button class="btn-sm gold" id="cpSave">Create</button><button class="btn-sm" id="cpCancel">Cancel</button></div></div>`;
    $('#cpCancel').addEventListener('click', () => { box.style.display = 'none'; });
    $('#cpSave').addEventListener('click', async () => {
      try {
        await api('/coupons', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: $('#cpCode').value, type: $('#cpType').value, value: Number($('#cpValue').value), min: Number($('#cpMin').value), description: $('#cpDesc').value }) });
        toast('Coupon created.'); box.style.display = 'none'; loadCoupons();
      } catch (e) { toast(e.message); }
    });
  });

  // ---- analytics ----
  async function loadAnalytics() {
    try {
      const j = await api('/reports');
      const total = j.total || { revenue: 0, orders: 0 };
      $('#analyticsStats').innerHTML = [
        ['Revenue (30d)', inr(total.revenue)],
        ['Orders (30d)', total.orders],
        ['Avg Order Value', total.orders ? inr(Math.round(total.revenue / total.orders)) : inr(0)],
        ['Top Product Revenue', j.topProducts?.[0] ? inr(j.topProducts[0].revenue) : inr(0)],
      ].map(([l, v]) => `<div class="stat-card"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
      const byDay = j.byDay || [];
      const max = Math.max(1, ...byDay.map((d) => d.revenue));
      $('#revenueChart').innerHTML = byDay.map((d) =>
        `<div class="bar-row"><span class="d">${esc(d.d)}</span><div class="bar" style="width:${Math.round((d.revenue / max) * 100)}%"></div><span class="v">${inr(d.revenue)} · ${d.orders} orders</span></div>`).join('') || '<p style="color:#888">No sales data yet.</p>';
      const top = j.topProducts || [];
      $('#topProducts').innerHTML = top.map((t) =>
        `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #2a2a2e"><span>${esc(t.name)}</span><span>${t.qty} sold · ${inr(t.revenue)}</span></div>`).join('') || '<p style="color:#888">No product sales yet.</p>';
    } catch (e) { $('#analyticsStats').innerHTML = '<p style="color:#ff8080">Could not load analytics.</p>'; }
  }

  // ---- appointments ----
  async function loadAppointments() {
    const j = await api('/appointments');
    $('#appointmentsTable').innerHTML = `<table class="admin-table"><thead><tr><th>Date</th><th>Customer</th><th>Store</th><th>Status</th></tr></thead><tbody>${
      j.appointments.map((a) => `<tr><td>${esc(a.date)} ${esc(a.time || '')}</td><td>${esc(a.name)}<br><small style="color:#888">${esc(a.email)}</small></td><td>${esc(a.store || '')}</td><td><span class="badge gold">${esc(a.status)}</span></td></tr>`).join('')}</tbody></table>` || '<p style="color:#888">No appointments.</p>';
  }

  boot();
})();
