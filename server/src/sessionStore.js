// SQLite-backed session store for express-session.
// Sessions persist across restarts (unlike the default MemoryStore).
import session from 'express-session';
import { db } from './db.js';

export class SqliteStore extends session.Store {
  get(sid, cb) {
    try {
      const row = db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires > ?')
        .get(sid, Date.now());
      cb(null, row ? JSON.parse(row.sess) : null);
    } catch (e) { cb(e); }
  }
  set(sid, sess, cb) {
    try {
      const expires = Date.now() + (sess.cookie?.maxAge || 7 * 24 * 3600 * 1000);
      db.prepare('INSERT OR REPLACE INTO sessions (sid, sess, expires) VALUES (?, ?, ?)')
        .run(sid, JSON.stringify(sess), expires);
      cb(null);
    } catch (e) { cb(e); }
  }
  destroy(sid, cb) {
    try { db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid); cb(null); }
    catch (e) { cb(e); }
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

// Periodically purge expired sessions.
setInterval(() => {
  try { db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now()); } catch {}
}, 60 * 60 * 1000).unref();
