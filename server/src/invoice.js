// Server-side invoice generator — renders a printable invoice from the
// server's own order record (never trusts client-supplied amounts).
// Equivalent to the proposed utils/invoiceGenerator.js.
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderInvoice(order) {
  const items = JSON.parse(order.items || '[]');
  const rows = items.map((it) => `<tr>
    <td>${esc(it.name)}</td><td class="r">${it.qty}</td>
    <td class="r">${inr(it.price)}</td><td class="r">${inr(it.price * it.qty)}</td></tr>`).join('');
  const date = new Date(order.created_at + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>Invoice ${esc(order.id)} | HORLOGE</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Georgia,serif;color:#1a1a1a;background:#fff;padding:40px 20px}
  .inv{max-width:720px;margin:0 auto}
  .head{display:flex;justify-content:space-between;border-bottom:2px solid #c9a86a;padding-bottom:20px;margin-bottom:24px}
  .brand{font-size:34px;letter-spacing:.28em}
  .brand small{display:block;font-size:10px;letter-spacing:.3em;color:#666;margin-top:4px}
  .meta{text-align:right;font-size:12px;color:#666;line-height:1.7}
  h2{font-size:22px;margin:26px 0 10px}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{text-align:left;padding:10px 8px;border-bottom:1px solid #ddd;color:#666;font-size:11px;letter-spacing:.08em;text-transform:uppercase}
  td{padding:12px 8px;border-bottom:1px solid #f0f0f0}
  .r{text-align:right}
  .tot{margin-top:18px;margin-left:auto;max-width:280px;font-size:13px}
  .tot .row{display:flex;justify-content:space-between;padding:6px 0}
  .tot .grand{border-top:2px solid #c9a86a;margin-top:8px;padding-top:12px;font-size:16px;font-weight:700}
  .foot{margin-top:40px;font-size:11px;color:#666;line-height:1.7;border-top:1px solid #eee;padding-top:16px}
  .noprint{text-align:center;margin-bottom:30px}
  .noprint button{background:#c9a86a;color:#fff;border:0;padding:12px 34px;font-size:13px;cursor:pointer;border-radius:3px}
  @media print{ .noprint{display:none} }
</style></head><body><div class="inv">
  <div class="noprint"><button onclick="window.print()">Print / Save as PDF</button></div>
  <div class="head"><div class="brand">HORLOGE<small>BEYOND TIME</small></div>
    <div class="meta"><b>Invoice ${esc(order.id)}</b><br>Date: ${date}<br>Status: ${esc(order.status)}<br>Payment: ${esc(order.pay)}</div></div>
  <h2>Bill To</h2>
  <p style="font-size:13px;line-height:1.7">${esc(order.name)}<br>${esc(order.address)}<br>${esc(order.email)} · ${esc(order.phone)}</p>
  <h2>Items</h2>
  <table><thead><tr><th>Timepiece</th><th class="r">Qty</th><th class="r">Unit Price</th><th class="r">Amount</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="tot">
    <div class="row"><span>Subtotal</span><span>${inr(order.sub)}</span></div>
    ${order.disc ? `<div class="row"><span>Discount${order.coupon ? ` (${esc(order.coupon)})` : ''}</span><span>− ${inr(order.disc)}</span></div>` : ''}
    <div class="row"><span>Tax</span><span>${inr(order.tax)}</span></div>
    <div class="row"><span>Shipping</span><span>${order.ship ? inr(order.ship) : 'Free'}</span></div>
    <div class="row grand"><span>Total</span><span>${inr(order.grand)}</span></div>
  </div>
  <div class="foot">HORLOGE — Beyond Time. This is a computer-generated invoice and does not require a signature.<br>
  For returns or support, contact care@horloge.in with your order number.</div>
</div></body></html>`;
}
