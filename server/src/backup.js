// Encrypted backup of the database: npm run backup (needs BACKUP_PASSPHRASE).
// File format: "CSBK1" | salt(16) | iv(12) | auth tag(16) | AES-256-GCM ciphertext.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dataDir } from './db.js';

export const MAGIC = Buffer.from('CSBK1');
export const deriveKey = (pass, salt) => crypto.scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export function requirePassphrase() {
  const pass = process.env.BACKUP_PASSPHRASE;
  if (!pass || pass.length < 12) {
    console.error('Set BACKUP_PASSPHRASE (at least 12 characters) to encrypt or decrypt backups. Keep it somewhere safe:');
    console.error('without it the backups cannot be opened.');
    process.exit(1);
  }
  return pass;
}

function main() {
  const pass = requirePassphrase();
  const dir = process.env.BACKUP_DIR || path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  const snapshot = path.join(dataDir, `.snapshot-${process.pid}.db`);

  // VACUUM INTO gives a consistent copy even while the server is running.
  const src = new DatabaseSync(path.join(dataDir, 'counselling.db'), { readOnly: true });
  src.exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`);
  src.close();

  try {
    const plain = fs.readFileSync(snapshot);
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(pass, salt), iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    const out = path.join(dir, `counselling-${stamp}.db.enc`);
    fs.writeFileSync(out, Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]), { mode: 0o600 });
    console.log(`Encrypted backup written: ${out}`);
  } finally {
    fs.rmSync(snapshot, { force: true });
  }

  const keep = Number(process.env.BACKUP_KEEP || 14);
  const files = fs.readdirSync(dir).filter((f) => /^counselling-.*\.db\.enc$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
