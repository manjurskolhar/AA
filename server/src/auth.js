import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { db, dataDir } from './db.js';

function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(dataDir, '.jwt-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

const SECRET = loadSecret();

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, SECRET, { expiresIn: '30d' });
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, ...rest } = u;
  return { ...rest, active: !!rest.active };
}

export function loadUser(id) {
  return db
    .prepare(
      `SELECT u.*, c.name AS college_name, p.name AS program_name
         FROM users u
         LEFT JOIN colleges c ON c.id = u.college_id
         LEFT JOIN programs p ON p.id = u.program_id
        WHERE u.id = ?`,
    )
    .get(id);
}

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please sign in'));
  try {
    const payload = jwt.verify(token, SECRET);
    const user = loadUser(payload.sub);
    if (!user || !user.active) return next(new HttpError(401, 'Account not available'));
    req.user = user;
    next();
  } catch {
    next(new HttpError(401, 'Session expired, please sign in again'));
  }
}

export const allow =
  (...roles) =>
  (req, _res, next) =>
    roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Not allowed for your role'));

/**
 * SQL condition (on students alias `s`) limiting rows to what the user may see:
 * admins see all, assistant admins see their program, faculty see their own students.
 */
export function studentScope(user) {
  if (user.role === 'admin') return { sql: '1=1', params: [] };
  if (user.role === 'assistant') return { sql: 's.program_id = ?', params: [user.program_id ?? -1] };
  return { sql: 's.faculty_id = ?', params: [user.id] };
}
