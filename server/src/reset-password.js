// Set a temporary password for an account from the server itself, for when nobody in the app can do it, such as
// the only Academic Advising Unit account:  npm run reset-password -- admin@university.edu
// Prints a new random temporary password once. The person must choose their own at their next sign-in, and every
// existing sign-in of that account ends. Run it on the server computer; it works while the server is running.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run reset-password -- <email>');
  process.exit(1);
}
const user = db.prepare('SELECT id, name, email, role, active, pending FROM users WHERE email = ?').get(email);
if (!user) {
  console.error(`No account with the email ${email}.`);
  process.exit(1);
}
if (user.pending) {
  console.error(`${user.email} is a registration waiting for approval; approve it in the app instead.`);
  process.exit(1);
}

// 12 characters from a set without look-alikes (0/O, 1/l/I), with at least one letter and one digit.
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const pick = (set) => set[crypto.randomInt(set.length)];
let temp;
do {
  temp = Array.from({ length: 12 }, () => pick(LETTERS + DIGITS)).join('');
} while (!/[A-Za-z]/.test(temp) || !/\d/.test(temp));

db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1,
              reset_requested_at = NULL, active = 1 WHERE id = ?`).run(bcrypt.hashSync(temp, 10), user.id);
db.prepare(`INSERT INTO audit_log (user_id, user_name, role, action, entity, entity_id, detail, ip)
            VALUES (NULL, 'Server command', NULL, 'password_reset', 'user', ?, ?, 'server')`)
  .run(String(user.id), `${user.email} (reset on the server${user.active ? '' : ', account turned back on'})`);

console.log(`Temporary password for ${user.name} <${user.email}> (${user.role}):\n\n    ${temp}\n`);
console.log('They must choose their own password when they sign in. If the account was locked after wrong passwords,');
console.log('the lock ends 15 minutes after the last attempt, or when the server restarts.');
