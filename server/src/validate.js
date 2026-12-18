// Zod input schemas — every write endpoint validates here (server-side).
import { z } from 'zod';

const email = z.string().trim().toLowerCase().email({ message: 'Enter a valid email address.' }).max(160);
const password = z.string().min(8, { message: 'Password must be at least 8 characters.' }).max(128);
const name = z.string().trim().min(2, { message: 'Please enter your name.' }).max(80);
const phone = z.string().trim().regex(/^[+\d][\d\s\-()]{6,19}$/, { message: 'Enter a valid phone number.' });
const pin = z.string().trim().regex(/^\d{6}$/, { message: 'Enter a 6-digit PIN code.' });

export const schemas = {
  register: z.object({ name, email, password }),
  login: z.object({ email, password: z.string().min(1, { message: 'Enter your password.' }).max(128) }),
  profile: z.object({ name }),
  address: z.object({
    name, phone,
    addr: z.string().trim().min(4, { message: 'Enter your street address.' }).max(200),
    city: z.string().trim().min(2).max(80), pin, state: z.string().trim().min(2).max(80),
  }),
  wishlist: z.object({ product_id: z.string().trim().min(1).max(80) }),
  cart: z.object({
    items: z.array(z.object({
      key: z.string().max(200), id: z.string().max(80),
      qty: z.number().int().min(1).max(99), variant: z.string().max(160).default(''),
    })).max(50),
  }),
  order: z.object({
    name, phone, email,
    address: z.string().trim().min(8).max(300),
    items: z.array(z.object({
      id: z.string().max(80), name: z.string().max(120),
      qty: z.number().int().min(1).max(99), price: z.number().int().min(0),
      variant: z.string().max(160).default(''),
    })).min(1).max(50),
    coupon: z.string().trim().max(40).default(''),
    pay: z.enum(['upi', 'card', 'netbanking', 'wallet', 'cod', 'emi', 'razorpay']),
    emi_months: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(18), z.literal(24)]).optional(),
    ship: z.number().int().min(0).max(100000).default(0),
    delivery: z.enum(['standard', 'express']).default('standard'),
    gift_wrap: z.boolean().default(false),
    gift_msg: z.string().trim().max(280).default(''),
    idemKey: z.string().trim().min(8).max(64).optional(),
  }).refine(data => data.pay !== 'emi' || data.emi_months !== undefined, {
    message: 'Select an EMI repayment tenure.', path: ['emi_months'],
  }),
  coupon: z.object({
    code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i, { message: 'Letters, numbers, - and _ only.' }),
    type: z.enum(['pct', 'flat']),
    value: z.number().int().min(1), min: z.number().int().min(0).default(0),
    description: z.string().trim().max(160).default(''),
    expires_at: z.string().datetime().optional(),
    brand: z.string().trim().max(80).default(''),
    campaign: z.string().trim().max(80).default(''),
  }),
  priceAlert: z.object({ product_id: z.string().trim().min(1).max(80), email }),
  productOverride: z.object({
    name: z.string().trim().max(120).optional(),
    brand: z.string().trim().max(80).optional(),
    price: z.number().int().min(0).optional(),
    mrp: z.number().int().min(0).optional(),
    stock: z.number().int().min(0).optional(),
    sku: z.string().trim().max(80).optional(),
    gender: z.union([z.literal(''), z.enum(['Men', 'Women', 'Unisex'])]).optional(),
    watchType: z.union([z.literal(''), z.enum(['Analog', 'Digital', 'Smartwatch', 'Chronograph'])]).optional(),
    strapMaterial: z.union([z.literal(''), z.enum(['Leather', 'Stainless Steel', 'Silicone'])]).optional(),
    dialShape: z.string().trim().max(40).optional(),
    dialColor: z.string().trim().max(40).optional(),
    strapColor: z.string().trim().max(40).optional(),
    waterResistance: z.string().trim().max(40).optional(),
    movementType: z.union([z.literal(''), z.enum(['Quartz', 'Automatic', 'Mechanical'])]).optional(),
    sizes: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
    imageGallery: z.array(z.string().trim().max(500)).max(12).optional(),
    featured: z.boolean().optional(),
    newArrival: z.boolean().optional(),
    badge: z.string().trim().max(40).optional(),
    tag: z.string().trim().max(120).optional(),
    desc: z.string().trim().max(2000).optional(),
    archived: z.boolean().optional(),
  }).passthrough(),
  status: z.object({ status: z.enum(['Confirmed', 'Preparing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled', 'Refunded']) }),
  newsletter: z.object({ email }),
  notify: z.object({ product_id: z.string().trim().min(1).max(80), email }),
  appointment: z.object({
    name, email, phone,
    store: z.string().trim().min(2).max(120),
    date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().trim().min(1).max(40),
    purpose: z.string().trim().min(2).max(60).default('viewing'),
    notes: z.string().trim().max(1000).default(''),
  }),
  contact: z.object({
    name, email, topic: z.string().trim().max(60).default(''),
    message: z.string().trim().min(4, { message: 'Please write your message.' }).max(4000),
  }),
  passwordReset: z.object({ token: z.string().min(10).max(200), password }),
  review: z.object({
    product_id: z.string().trim().min(1).max(80),
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().max(120).default(''),
    body: z.string().trim().min(4, { message: 'Please write a few words.' }).max(2000),
    images: z.array(z.string().max(200)).max(4).default([]),
  }),
  reviewStatus: z.object({ status: z.enum(['approved', 'rejected']) }),
  userRole: z.object({ role: z.enum(['customer', 'manager', 'admin']) }),
  returnStatus: z.object({ status: z.enum(['Requested', 'Approved', 'Rejected', 'Received', 'Refunded']) }),
  tracking: z.object({
    tracking_id: z.string().max(60).optional().nullable(),
    courier: z.string().max(60).optional().nullable()
  }),
  setting: z.object({
    key: z.string().trim().min(1).max(60),
    value: z.string().max(500),
  }),
};

// Parse helper: returns {ok, data} or sends 400 with field errors.
export function parse(res, schema, body) {
  const r = schema.safeParse(body);
  if (!r.success) {
    const first = r.error.issues[0];
    res.status(400).json({ ok: false, error: first.message, field: first.path.join('.') });
    return null;
  }
  return r.data;
}
