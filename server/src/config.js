import { fileURLToPath } from 'node:url';

// HORLOGE backend configuration. All secrets come from the environment;
// never commit real values (see .env.example).
export const config = {
  port: Number(process.env.PORT || 8080),
  env: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH || fileURLToPath(new URL('../data/horloge.db', import.meta.url)),
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret-change-me',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  // In production set COOKIE_SECURE=1 (HTTPS) and a strong SESSION_SECRET.
  cookieSecure: process.env.COOKIE_SECURE === '1',
  // Seed admin (change via env in production; password is hashed on seed).
  adminEmail: process.env.ADMIN_EMAIL || 'admin@horloge.in',
  adminPassword: process.env.ADMIN_PASSWORD || 'horloge123',
  adminName: process.env.ADMIN_NAME || 'Atelier Admin',
};
if (config.env === 'production' && config.sessionSecret === 'dev-only-secret-change-me') {
  console.error('FATAL: set a strong SESSION_SECRET in production.');
  process.exit(1);
}

