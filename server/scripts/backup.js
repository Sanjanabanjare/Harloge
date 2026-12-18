#!/usr/bin/env node
// HORLOGE database backup — online SQLite backup API + rotation.
// Usage: DB_PATH=server/data/horloge.db BACKUP_DIR=/var/backups/horloge node scripts/backup.js
// Keeps the last 14 daily backups. Run daily from cron/systemd timer.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dbPath = process.env.DB_PATH || fileURLToPath(new URL('../data/horloge.db', import.meta.url));
const backupDir = process.env.BACKUP_DIR || fileURLToPath(new URL('../data/backups', import.meta.url));
const keep = Number(process.env.BACKUP_KEEP || 14);

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found: ${dbPath}`);
  process.exit(1);
}
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 10);
const dest = path.join(backupDir, `horloge-${stamp}.db`);

// SQLite online backup: consistent snapshot even while the app is running.
const src = new DatabaseSync(dbPath, { readOnly: true });
try {
  src.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
} finally {
  src.close();
}

// Verify the backup opens and passes an integrity check.
const check = new DatabaseSync(dest, { readOnly: true });
try {
  const row = check.prepare('PRAGMA integrity_check').get();
  if (row?.integrity_check !== 'ok') throw new Error('integrity_check failed: ' + row?.integrity_check);
} finally {
  check.close();
}

// Rotation: keep the newest `keep` backups.
const files = fs.readdirSync(backupDir)
  .filter(f => /^horloge-\d{4}-\d{2}-\d{2}\.db$/.test(f))
  .sort();
while (files.length > keep) {
  const old = files.shift();
  fs.unlinkSync(path.join(backupDir, old));
  console.log('Rotated out:', old);
}

const size = (fs.statSync(dest).size / 1024).toFixed(1);
console.log(`Backup OK: ${dest} (${size} KB, integrity ok)`);
