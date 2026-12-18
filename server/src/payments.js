// Razorpay integration — live when RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET are set,
// otherwise checkout stays in test mode (no real charges).
// Uses the Razorpay REST API directly (no SDK) to keep dependencies minimal.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { db, uid } from './db.js';

export const razorpayEnabled = () => Boolean(config.razorpayKeyId && config.razorpayKeySecret);

async function rzpCall(path, body) {
  const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: { 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.description || 'Razorpay request failed.');
    err.status = res.status; throw err;
  }
  return data;
}

/** Create a Razorpay order for a HORLOGE order. Amount in paise. */
export async function createRazorpayOrder(horlogeOrderId, amountPaise, receipt) {
  const rzp = await rzpCall('/orders', {
    amount: amountPaise, currency: 'INR', receipt,
    notes: { horloge_order: horlogeOrderId },
  });
  return rzp; // { id: 'order_...', amount, currency, status }
}

/** Verify the Razorpay payment signature (Checkout.js callback). */
export function verifyPaymentSignature(orderId, paymentId, signature) {
  const expected = createHmac('sha256', config.razorpayKeySecret)
    .update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Record a payment transaction (success, failure, refund). */
export function recordPayment({ orderId, provider = 'razorpay', reference = '', amount = 0, status = 'success', method = '', failureReason = '' }) {
  db.prepare(`INSERT INTO payments (id, order_id, provider, payment_reference, amount, status, method, failure_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
    .run(uid(), orderId, provider, reference, amount, status, method, failureReason);
}
