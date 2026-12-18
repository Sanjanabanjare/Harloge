// Minimal structured logger — JSON lines in production, human-readable in dev.
// No new dependencies. Never log secrets, passwords, tokens, or session ids.
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const level = LEVELS[(process.env.LOG_LEVEL || '').toLowerCase()] ??
              (process.env.NODE_ENV === 'production' ? 1 : 0);
const json = process.env.NODE_ENV === 'production';

function write(lv, msg, fields = {}) {
  if (LEVELS[lv] < level) return;
  const rec = { t: new Date().toISOString(), lv, msg, ...fields };
  const line = json ? JSON.stringify(rec) : `${rec.t} [${lv}] ${msg}` +
    (Object.keys(fields).length ? ' ' + JSON.stringify(fields) : '');
  (lv === 'error' || lv === 'warn' ? process.stderr : process.stdout).write(line + '\n');
}

export const log = {
  debug: (msg, f) => write('debug', msg, f),
  info:  (msg, f) => write('info',  msg, f),
  warn:  (msg, f) => write('warn',  msg, f),
  error: (msg, f) => write('error', msg, f),
};

// Redact anything that looks like a secret before logging.
export function redact(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = /pass|secret|token|auth|cookie|session|key/i.test(k) ? '[redacted]'
      : (v && typeof v === 'object' ? redact(v) : v);
  }
  return out;
}
