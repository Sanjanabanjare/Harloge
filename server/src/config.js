
import { fileURLToPath } from 'node:url';

export const config = {
  port: Number(process.env.PORT || 8080),
  env: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH || fileURLToPath(new URL('../data/horloge.db', import.meta.url)),

  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret-change-me',

  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',

  cookieSecure: process.env.COOKIE_SECURE === '1',

  adminEmail: process.env.ADMIN_EMAIL || 'admin@horloge.in',
  adminPassword: process.env.ADMIN_PASSWORD || 'horloge123',
  adminName: process.env.ADMIN_NAME || 'Atelier Admin',
};

if (
  config.env === 'production' &&
  (
    config.sessionSecret === 'dev-only-secret-change-me' ||
    config.adminPassword === 'horloge123'
  )
) {
  console.error('FATAL: Set production session and admin credentials.');
  process.exit(1);
}
