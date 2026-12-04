// Decrypt a backup: npm run restore -- <file.db.enc> [output.db]  (needs BACKUP_PASSPHRASE).
// Writes a separate file; to use it, stop the server and replace data/counselling.db with it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { MAGIC, deriveKey, requirePassphrase } from './backup.js';

const [input, output = input?.replace(/\.enc$/, '') + '.restored.db'] = process.argv.slice(2);
if (!input) {
  console.error('Usage: npm run restore -- <backup.db.enc> [output.db]');
  process.exit(1);
}
const pass = requirePassphrase();
const buf = fs.readFileSync(input);
if (!buf.subarray(0, 5).equals(MAGIC)) {
  console.error('Not a counselling backup file.');
  process.exit(1);
}
const salt = buf.subarray(5, 21);
const iv = buf.subarray(21, 33);
const tag = buf.subarray(33, 49);
try {
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(pass, salt), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(buf.subarray(49)), decipher.final()]);
  fs.writeFileSync(output, plain, { mode: 0o600 });
  console.log(`Decrypted to ${output}. Stop the server, then replace data/counselling.db with this file to restore.`);
} catch {
  console.error('Wrong passphrase, or the file is damaged.');
  process.exit(1);
}
