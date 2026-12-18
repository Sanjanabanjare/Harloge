// Email delivery abstraction.
// Development: messages are stored in the `outbox` table and logged to the
// console (no real email is sent). Production: plug in an SMTP/API provider
// (e.g. Resend, SES) here — the call sites don't change.
import { db, uid } from './db.js';
import { config } from './config.js';

export function sendMail({ to, subject, body }) {
  db.prepare('INSERT INTO outbox (id, to_email, subject, body) VALUES (?, ?, ?, ?)')
    .run(uid(), to, subject, body);
  if (config.env !== 'production') {
    console.log(`[mail:dev] to=${to} subject="${subject}"`);
  }
  // Production hook (example):
  // if (config.env === 'production') await resend.emails.send({ from, to, subject, text: body });
}

export function verificationEmail(to, link) {
  sendMail({ to, subject: 'Verify your HORLOGE account',
    body: `Welcome to HORLOGE.\n\nPlease verify your email address:\n${link}\n\nThis link expires in 24 hours.` });
}

export function resetEmail(to, link) {
  sendMail({ to, subject: 'Reset your HORLOGE password',
    body: `We received a password-reset request.\n\nReset your password:\n${link}\n\nThis link expires in 1 hour. If you didn't ask for this, ignore this email.` });
}
