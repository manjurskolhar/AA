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

const TOKEN_TTL = process.env.TOKEN_TTL || '7d';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, ver: user.token_version ?? 0 }, SECRET, { expiresIn: TOKEN_TTL });
}

// A link that downloads one report for two minutes, so a phone browser can open it without the sign-in header.
export function signDownload(user, payload) {
  return jwt.sign({ sub: user.id, ver: user.token_version ?? 0, dl: payload }, SECRET, { expiresIn: '2m' });
}

export function verifyDownload(token) {
  try {
    const p = jwt.verify(token, SECRET);
    const user = p.dl && loadUser(p.sub);
    if (!user || !user.active || (p.ver ?? 0) !== user.token_version) return null;
    return { user, payload: p.dl };
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, token_version, ...rest } = u;
  return { ...rest, active: !!rest.active, must_change_password: !!rest.must_change_password };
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

// Routes a user who must change their password may still use.
const PASSWORD_CHANGE_ALLOWED = new Set(['/me', '/me/password']);

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please sign in'));
  try {
    const payload = jwt.verify(token, SECRET);
    const user = loadUser(payload.sub);
    if (!user || !user.active) return next(new HttpError(401, 'Account not available'));
    if ((payload.ver ?? 0) !== user.token_version) return next(new HttpError(401, 'You were signed out. Please sign in again.'));
    req.user = user;
  } catch {
    return next(new HttpError(401, 'Session expired, please sign in again'));
  }
  if (req.user.must_change_password && !PASSWORD_CHANGE_ALLOWED.has(req.path)) {
    return next(new HttpError(403, 'Please change your password first'));
  }
  next();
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
  if (user.role === 'chairman') return { sql: 's.program_id IN (SELECT id FROM programs WHERE college_id = ?)', params: [user.college_id ?? -1] };
  if (user.role === 'assistant') return { sql: 's.program_id = ?', params: [user.program_id ?? -1] };
  return { sql: 's.faculty_id = ?', params: [user.id] };
}
