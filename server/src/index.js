import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, tx } from './db.js';
import { HttpError, signToken, signDownload, verifyDownload, publicUser, loadUser, requireAuth, allow, studentScope } from './auth.js';
import { programReport, collegeWorkbook, periodDays } from './reports.js';
import { parseStudentSheet, buildTemplate, buildRosterTemplate, norm } from './excel.js';
import { ensureAdmin } from './seed.js';
import {
  audit, clearLoginFailures, corsOptions, loginLockedFor, passwordProblem, rateLimit, recordLoginFailure, securityHeaders,
} from './security.js';

const app = express();
app.disable('x-powered-by');
// Behind a tunnel or reverse proxy (ngrok, Cloudflare, Caddy) set TRUST_PROXY=1 so client IPs are real.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(securityHeaders);
app.use(cors(corsOptions()));
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, max: 600, message: 'Too many requests, slow down and try again in a minute' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Wrap sync/async handlers so thrown errors reach the error middleware.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const str = (v, max = 500) => (v == null ? null : String(v).trim().slice(0, max) || null);
function required(body, ...fields) {
  for (const f of fields) if (!str(body[f])) throw new HttpError(400, `${f.replace(/_/g, ' ')} is required`);
}
const isAdmin = (u) => u.role === 'admin';

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---------- Auth ----------
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
app.post('/api/auth/login', rateLimit({ windowMs: 60_000, max: 20, message: 'Too many sign-in attempts, wait a minute' }), h((req, res) => {
  required(req.body, 'email', 'password');
  const email = str(req.body.email, 200);
  const locked = loginLockedFor(email);
  if (locked) {
    audit(req, 'login_blocked', 'user', null, email, null);
    throw new HttpError(429, `Too many wrong passwords. Try again in ${locked} minute${locked === 1 ? '' : 's'}.`);
  }
  const row = db.prepare('SELECT id, password_hash, active, pending FROM users WHERE email = ?').get(email);
  // Compare against a dummy hash when the email is unknown so timing does not reveal which emails exist.
  const ok = bcrypt.compareSync(String(req.body.password), row?.password_hash || DUMMY_HASH);
  if (!row || !ok) {
    const nowLocked = recordLoginFailure(email);
    audit(req, 'login_failed', 'user', row?.id ?? null, email, null);
    throw new HttpError(401, nowLocked ? 'Too many wrong passwords. Account locked for 15 minutes.' : 'Wrong email or password');
  }
  if (row.pending) throw new HttpError(403, 'Your registration is waiting for approval by your College Chairperson or Assistant Chairperson');
  if (!row.active) throw new HttpError(403, 'This account has been deactivated');
  clearLoginFailures(email);
  db.prepare('UPDATE users SET reset_requested_at = NULL WHERE id = ? AND reset_requested_at IS NOT NULL').run(row.id);
  const user = loadUser(row.id);
  audit(req, 'login', 'user', user.id, null, user);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

// Public so a phone browser can download it; contains only program codes and names.
app.get('/api/public/template', h(async (req, res) => {
  const programs = db.prepare('SELECT code, name FROM programs WHERE college_id = COALESCE(?, college_id) ORDER BY name')
    .all(req.query.college_id ? Number(req.query.college_id) : null);
  const buf = await buildTemplate(programs);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="student-list-template.xlsx"');
  res.send(Buffer.from(buf));
}));

app.get('/api/public/report/:token', h(async (req, res) => {
  const link = verifyDownload(req.params.token);
  if (!link || !['admin', 'chairman', 'assistant'].includes(link.user.role)) throw new HttpError(401, 'This download link has expired. Open the report again.');
  const { programId, collegeId, days } = link.payload;
  const programs = reportPrograms(link.user, { collegeId: link.user.role === 'chairman' ? link.user.college_id : collegeId, programId });
  if (!programs.length) throw new HttpError(404, 'Program not found');
  const college = db.prepare('SELECT id, name FROM colleges WHERE id = ?').get(programs[0].college_id);
  const buf = await collegeWorkbook(college, programs.map((p) => p.id), days);
  const slug = (programId ? db.prepare('SELECT code FROM programs WHERE id = ?').get(programId).code : college.name)
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="advising-report-${slug}-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(buf));
}));

// ---------- Faculty self-registration ----------
// Lists colleges and programs (names only) for the sign-up form.
app.get('/api/public/programs', (_req, res) => {
  res.json(db.prepare(`SELECT p.id, p.code, p.name, p.college_id, c.name AS college_name
                         FROM programs p JOIN colleges c ON c.id = p.college_id ORDER BY c.name, p.name`).all());
});

// Optional: REGISTER_EMAIL_DOMAINS=kfu.edu.sa,university.edu limits sign-up to university addresses.
const REGISTER_DOMAINS = String(process.env.REGISTER_EMAIL_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);

app.post('/api/public/register', rateLimit({ windowMs: 60_000, max: 5, message: 'Too many registrations from this device, wait a minute' }), h((req, res) => {
  required(req.body, 'name', 'email', 'password', 'program_id');
  const email = str(req.body.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
  if (REGISTER_DOMAINS.length && !REGISTER_DOMAINS.includes(email.split('@')[1])) {
    throw new HttpError(400, `Use your university email (${REGISTER_DOMAINS.map((d) => '@' + d).join(' or ')})`);
  }
  const problem = passwordProblem(req.body.password, email);
  if (problem) throw new HttpError(400, problem);
  const program = db.prepare('SELECT id, college_id FROM programs WHERE id = ?').get(Number(req.body.program_id));
  if (!program) throw new HttpError(400, 'Choose your program');
  const name = str(req.body.name, 200);
  if (name.length < 3) throw new HttpError(400, 'Enter your full name');
  try {
    const r = db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, college_id, program_id, active, pending)
                          VALUES (?, ?, ?, ?, 'faculty', ?, ?, 0, 1)`)
      .run(name, email, str(req.body.phone, 40), bcrypt.hashSync(String(req.body.password), 10), program.college_id, program.id);
    audit(req, 'registration_requested', 'user', r.lastInsertRowid, `faculty ${email}`, null);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'That email is already registered. Sign in, or use Forgot password? on the sign-in page.');
    throw e;
  }
  res.status(201).json({ ok: true, message: 'You can sign in once your College Chairperson or Assistant Chairperson approves it.' });
}));

// "Forgot password?" on the sign-in page. The answer is the same whether or not the email has an account, so it
// cannot be used to find out who is registered. The request appears for whoever may reset that person's password.
const FORGOT_MESSAGE = 'If this email has an account, your College Chairperson or Assistant Chairperson has been asked to reset your password. They will give you a temporary password; you choose your own when you sign in.';
app.post('/api/public/forgot-password', rateLimit({ windowMs: 60_000, max: 5, message: 'Too many requests from this device, wait a minute' }), h((req, res) => {
  required(req.body, 'email');
  const email = str(req.body.email, 200);
  const u = db.prepare('SELECT id, name, role, email, reset_requested_at FROM users WHERE email = ? AND active = 1 AND pending = 0').get(email);
  if (u && !u.reset_requested_at) {
    db.prepare("UPDATE users SET reset_requested_at = datetime('now') WHERE id = ?").run(u.id);
    audit(req, 'password_reset_requested', 'user', u.id, u.email, null);
  }
  res.json({ ok: true, message: FORGOT_MESSAGE });
}));

app.get('/api/public/roster-template', h(async (_req, res) => {
  const buf = await buildRosterTemplate();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="course-roster-template.xlsx"');
  res.send(Buffer.from(buf));
}));

app.use('/api', requireAuth);

app.get('/api/me', (req, res) => res.json(publicUser(req.user)));

app.post('/api/me/password', h((req, res) => {
  required(req.body, 'current_password', 'new_password');
  if (!bcrypt.compareSync(String(req.body.current_password), req.user.password_hash)) {
    throw new HttpError(400, 'Current password is wrong');
  }
  const problem = passwordProblem(req.body.new_password, req.user.email);
  if (problem) throw new HttpError(400, problem);
  if (bcrypt.compareSync(String(req.body.new_password), req.user.password_hash)) throw new HttpError(400, 'Choose a different password from the current one');
  // New token version signs out every other device; this device gets a fresh token.
  db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?`)
    .run(bcrypt.hashSync(String(req.body.new_password), 10), req.user.id);
  audit(req, 'password_changed', 'user', req.user.id);
  const user = loadUser(req.user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

// ---------- Colleges & programs ----------
app.get('/api/colleges', (_req, res) => {
  res.json(db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM programs p WHERE p.college_id = c.id) AS program_count
      FROM colleges c ORDER BY c.name`).all());
});

app.post('/api/colleges', allow('admin'), h((req, res) => {
  required(req.body, 'name');
  try {
    const r = db.prepare('INSERT INTO colleges (name) VALUES (?)').run(str(req.body.name, 200));
    res.status(201).json(db.prepare('SELECT * FROM colleges WHERE id = ?').get(r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'A college with that name already exists');
    throw e;
  }
}));

app.delete('/api/colleges/:id', allow('admin'), h((req, res) => {
  const used = db.prepare('SELECT COUNT(*) n FROM students s JOIN programs p ON p.id = s.program_id WHERE p.college_id = ?').get(req.params.id).n;
  if (used) throw new HttpError(409, `This college still has ${used} students`);
  db.prepare('DELETE FROM colleges WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

const splitAliases = (v) => String(v ?? '').split(/[,;\n]/).map((a) => a.trim()).filter(Boolean);
/** Other names as stored: trimmed, de-duplicated, comma-separated. */
function cleanAliases(v) {
  const seen = new Set();
  const out = [];
  for (const a of (Array.isArray(v) ? v : splitAliases(v))) {
    const t = String(a).trim().slice(0, 120);
    if (t && !seen.has(norm(t))) { seen.add(norm(t)); out.push(t); }
  }
  return out.slice(0, 20).join(', ') || null;
}
/** Refuse a name that already means another program of the same college, so matching stays unambiguous. */
function checkProgramNames(collegeId, selfId, name, code, aliases) {
  const others = db.prepare('SELECT * FROM programs WHERE college_id = ? AND id != ?').all(collegeId, selfId ?? -1);
  for (const n of [name, code, ...splitAliases(aliases)]) {
    const clash = others.find((o) => norm(o.code) === norm(n) || programNames(o).includes(norm(n)));
    if (clash) throw new HttpError(409, `"${n}" already means ${clash.code} in this college`);
  }
}

app.get('/api/programs', (req, res) => {
  const params = [];
  let where = '1=1';
  const collegeId = req.query.college_id || (req.user.role !== 'admin' ? req.user.college_id : null);
  if (collegeId) {
    where = 'p.college_id = ?';
    params.push(collegeId);
  }
  res.json(db.prepare(`
    SELECT p.*, c.name AS college_name,
           (SELECT COUNT(*) FROM students s WHERE s.program_id = p.id) AS student_count
      FROM programs p JOIN colleges c ON c.id = p.college_id
     WHERE ${where} ORDER BY c.name, p.name`).all(...params));
});

app.post('/api/programs', allow('admin', 'chairman'), h((req, res) => {
  // A college chairman adds programs to their own college only.
  if (req.user.role === 'chairman') req.body.college_id = req.user.college_id;
  required(req.body, 'name', 'code', 'college_id');
  const aliases = cleanAliases(req.body.aliases);
  checkProgramNames(Number(req.body.college_id), null, str(req.body.name, 200), str(req.body.code, 30), aliases);
  try {
    const r = db.prepare('INSERT INTO programs (college_id, name, code, aliases) VALUES (?, ?, ?, ?)')
      .run(Number(req.body.college_id), str(req.body.name, 200), str(req.body.code, 30).toUpperCase(), aliases);
    res.status(201).json(db.prepare('SELECT * FROM programs WHERE id = ?').get(r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'That program code already exists in this college');
    if (String(e.message).includes('FOREIGN KEY')) throw new HttpError(400, 'Unknown college');
    throw e;
  }
}));

app.put('/api/programs/:id', allow('admin', 'chairman'), h((req, res) => {
  const prog = db.prepare('SELECT * FROM programs WHERE id = ?').get(req.params.id);
  if (!prog || (req.user.role === 'chairman' && prog.college_id !== req.user.college_id)) throw new HttpError(404, 'Program not found');
  const name = str(req.body.name, 200) ?? prog.name;
  const code = (str(req.body.code, 30) ?? prog.code).toUpperCase();
  const aliases = req.body.aliases === undefined ? prog.aliases : cleanAliases(req.body.aliases);
  checkProgramNames(prog.college_id, prog.id, name, code, aliases);
  try {
    db.prepare('UPDATE programs SET name = ?, code = ?, aliases = ? WHERE id = ?').run(name, code, aliases, prog.id);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'That program code already exists in this college');
    throw e;
  }
  audit(req, 'program_updated', 'program', prog.id, `${code}: ${name}${aliases ? ` (also: ${aliases})` : ''}`);
  res.json(db.prepare('SELECT * FROM programs WHERE id = ?').get(prog.id));
}));

app.delete('/api/programs/:id', allow('admin', 'chairman'), h((req, res) => {
  const prog = db.prepare('SELECT * FROM programs WHERE id = ?').get(req.params.id);
  if (!prog || (req.user.role === 'chairman' && prog.college_id !== req.user.college_id)) throw new HttpError(404, 'Program not found');
  const used = db.prepare('SELECT COUNT(*) n FROM students WHERE program_id = ?').get(req.params.id).n;
  if (used) throw new HttpError(409, `This program still has ${used} students`);
  db.prepare('DELETE FROM programs WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- Users ----------
const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.phone, u.role, u.college_id, u.program_id, u.active, u.created_at,
         c.name AS college_name, p.name AS program_name,
         (SELECT COUNT(*) FROM students s WHERE s.faculty_id = u.id) AS student_count
    FROM users u
    LEFT JOIN colleges c ON c.id = u.college_id
    LEFT JOIN programs p ON p.id = u.program_id`;

app.get('/api/users', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const where = ['u.pending = 0'];
  const params = [];
  if (req.query.role) { where.push('u.role = ?'); params.push(req.query.role); }
  if (req.query.program_id) { where.push('u.program_id = ?'); params.push(Number(req.query.program_id)); }
  if (req.user.role === 'chairman') {
    where.push("u.role IN ('assistant', 'faculty') AND u.college_id = ?");
    params.push(req.user.college_id ?? -1);
  }
  if (req.user.role === 'assistant') {
    where.push("u.role = 'faculty' AND u.college_id = ?");
    params.push(req.user.college_id ?? -1);
  }
  const rows = db.prepare(`${USER_SELECT} WHERE ${where.join(' AND ')} ORDER BY u.role, p.name IS NULL DESC, p.name, u.name`).all(...params);
  res.json(rows.map((r) => ({ ...r, active: !!r.active })));
});

app.post('/api/users', allow('admin', 'chairman', 'assistant'), h((req, res) => {
  required(req.body, 'name', 'email', 'password', 'role');
  const role = req.body.role;
  if (!['admin', 'chairman', 'assistant', 'faculty'].includes(role)) throw new HttpError(400, 'Unknown role');
  const problem = passwordProblem(req.body.password, String(req.body.email));
  if (problem) throw new HttpError(400, problem);

  let collegeId = req.body.college_id ? Number(req.body.college_id) : null;
  let programId = req.body.program_id ? Number(req.body.program_id) : null;
  if (req.user.role === 'assistant') {
    if (role !== 'faculty') throw new HttpError(403, 'Assistant Chairpersons can only add faculty');
    collegeId = req.user.college_id;
    programId = req.user.program_id;
  }
  if (req.user.role === 'chairman') {
    if (!['assistant', 'faculty'].includes(role)) throw new HttpError(403, 'A College Chairperson adds Assistant Chairpersons and faculty only');
    collegeId = req.user.college_id;
  }
  if (role === 'assistant' || role === 'faculty') {
    if (!programId) throw new HttpError(400, `Choose the program this ${role === 'faculty' ? 'faculty member' : 'Assistant Chairperson'} belongs to`);
    const prog = db.prepare('SELECT college_id FROM programs WHERE id = ?').get(programId);
    if (!prog) throw new HttpError(400, 'Unknown program');
    if (req.user.role === 'chairman' && prog.college_id !== req.user.college_id) throw new HttpError(403, 'That program is not in your college');
    collegeId = prog.college_id;
  }
  if (role === 'chairman') {
    if (!collegeId || !db.prepare('SELECT 1 FROM colleges WHERE id = ?').get(collegeId)) throw new HttpError(400, 'Choose the college this College Chairperson leads');
    programId = null;
  }
  if (role === 'admin') { collegeId = null; programId = null; }

  try {
    const r = db.prepare(`INSERT INTO users (name, email, phone, password_hash, role, college_id, program_id, must_change_password)
                          VALUES (?, ?, ?, ?, ?, ?, ?, 1)`)
      .run(str(req.body.name, 200), str(req.body.email, 200), str(req.body.phone, 40),
        bcrypt.hashSync(String(req.body.password), 10), role, collegeId, programId);
    audit(req, 'user_created', 'user', r.lastInsertRowid, `${role} ${str(req.body.email, 200)}`);
    res.status(201).json(db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'That email is already registered');
    throw e;
  }
}));

// Registrations waiting for approval: the Advising Unit sees all, a chairman their college, an assistant chairman their program.
function registrationScope(user) {
  if (user.role === 'chairman') return { sql: 'u.college_id = ?', params: [user.college_id ?? -1] };
  if (user.role === 'assistant') return { sql: 'u.program_id = ?', params: [user.program_id ?? -1] };
  return { sql: '1=1', params: [] };
}

app.get('/api/registrations', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const scope = registrationScope(req.user);
  res.json(db.prepare(`${USER_SELECT} WHERE u.pending = 1 AND ${scope.sql} ORDER BY u.created_at`).all(...scope.params));
});

function pendingFor(req) {
  const scope = registrationScope(req.user);
  const u = db.prepare(`SELECT u.* FROM users u WHERE u.id = ? AND u.pending = 1 AND ${scope.sql}`).get(Number(req.params.id), ...scope.params);
  if (!u) throw new HttpError(404, 'Registration not found or already handled');
  return u;
}

app.post('/api/registrations/:id/approve', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const u = pendingFor(req);
  db.prepare('UPDATE users SET pending = 0, active = 1 WHERE id = ?').run(u.id);
  audit(req, 'registration_approved', 'user', u.id, u.email);
  res.json(db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(u.id));
});

// Declining removes the request (it holds no records yet), so the person can register again if it was a mistake.
app.post('/api/registrations/:id/decline', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const u = pendingFor(req);
  db.prepare('DELETE FROM users WHERE id = ? AND pending = 1').run(u.id);
  audit(req, 'registration_declined', 'user', u.id, u.email);
  res.json({ ok: true });
});

// Password reset requests the user may act on: the same people they may reset a password for.
function resetScope(user) {
  if (user.role === 'chairman') return { sql: "u.role IN ('assistant', 'faculty') AND u.college_id = ?", params: [user.college_id ?? -1] };
  if (user.role === 'assistant') {
    return { sql: "u.role = 'faculty' AND u.college_id = ? AND (u.program_id IS NULL OR u.program_id = ?)", params: [user.college_id ?? -1, user.program_id ?? -1] };
  }
  return { sql: 'u.id != ?', params: [user.id] };
}

app.get('/api/password-requests', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const scope = resetScope(req.user);
  const select = USER_SELECT.replace('u.created_at,', 'u.created_at, u.reset_requested_at,');
  res.json(db.prepare(`${select} WHERE u.reset_requested_at IS NOT NULL AND u.pending = 0 AND ${scope.sql} ORDER BY u.reset_requested_at`)
    .all(...scope.params).map((r) => ({ ...r, active: !!r.active })));
});

// Clears a request without resetting, for example when the person has remembered or did not ask.
app.post('/api/password-requests/:id/dismiss', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const scope = resetScope(req.user);
  const u = db.prepare(`SELECT u.* FROM users u WHERE u.id = ? AND u.reset_requested_at IS NOT NULL AND ${scope.sql}`).get(Number(req.params.id), ...scope.params);
  if (!u) throw new HttpError(404, 'Request not found or already handled');
  db.prepare('UPDATE users SET reset_requested_at = NULL WHERE id = ?').run(u.id);
  audit(req, 'password_reset_dismissed', 'user', u.id, u.email);
  res.json({ ok: true });
});

app.put('/api/users/:id', allow('admin', 'chairman', 'assistant'), h((req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ? AND pending = 0').get(req.params.id);
  if (!target) throw new HttpError(404, 'User not found');
  if (req.user.role === 'chairman' && (!['assistant', 'faculty'].includes(target.role) || target.college_id !== req.user.college_id)) {
    throw new HttpError(403, 'You can only manage Assistant Chairpersons and faculty in your college');
  }
  if (req.user.role === 'assistant' && (target.role !== 'faculty' || target.college_id !== req.user.college_id
      || (target.program_id != null && target.program_id !== req.user.program_id))) {
    throw new HttpError(403, 'You can only manage faculty in your program');
  }
  // Moving a faculty member to another program: within the college for a chairman, to their own program for an assistant.
  let newProgram = null;
  if (req.body.program_id != null && Number(req.body.program_id) !== target.program_id) {
    if (target.role !== 'faculty') throw new HttpError(400, 'Only a faculty member can be moved to another program here');
    newProgram = db.prepare('SELECT id, college_id FROM programs WHERE id = ?').get(Number(req.body.program_id));
    if (!newProgram) throw new HttpError(400, 'Unknown program');
    if (req.user.role === 'chairman' && newProgram.college_id !== req.user.college_id) throw new HttpError(403, 'That program is not in your college');
    if (req.user.role === 'assistant' && newProgram.id !== req.user.program_id) throw new HttpError(403, 'You can only add faculty to your own program');
  }
  if (target.id === req.user.id && req.body.active === false) throw new HttpError(400, 'You cannot deactivate yourself');
  const b = req.body;
  if (b.password) {
    const problem = passwordProblem(b.password, target.email);
    if (problem) throw new HttpError(400, problem);
  }
  tx(() => {
    db.prepare(`UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), active = COALESCE(?, active)
                 WHERE id = ?`)
      .run(str(b.name, 200), str(b.phone, 40), b.active == null ? null : b.active ? 1 : 0, target.id);
    if (newProgram) db.prepare('UPDATE users SET program_id = ?, college_id = ? WHERE id = ?').run(newProgram.id, newProgram.college_id, target.id);
    if (b.password) {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, reset_requested_at = NULL WHERE id = ?')
        .run(bcrypt.hashSync(String(b.password), 10), target.id);
    }
    if (b.active === false && target.active) db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(target.id);
  });
  if (b.password) {
    clearLoginFailures(target.email);
    audit(req, 'password_reset', 'user', target.id, target.email);
  }
  if (newProgram) audit(req, 'user_program_changed', 'user', target.id, `${target.email} program ${target.program_id ?? 'none'} -> ${newProgram.id}`);
  if (b.active === false && target.active) audit(req, 'user_deactivated', 'user', target.id, target.email);
  else if (b.active === true && !target.active) audit(req, 'user_reactivated', 'user', target.id, target.email);
  res.json(db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(target.id));
}));

// Removing an Assistant Chairperson: their College Chairperson, or the Advising Unit. They hold no student records,
// so nothing else goes with them; the activity log keeps their name on what they did.
app.delete('/api/users/:id', allow('admin', 'chairman'), h((req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ? AND pending = 0').get(Number(req.params.id));
  if (!target) throw new HttpError(404, 'User not found');
  if (target.role !== 'assistant') throw new HttpError(400, 'Only Assistant Chairperson accounts can be deleted here. Turn other accounts off instead.');
  if (req.user.role === 'chairman' && target.college_id !== req.user.college_id) {
    throw new HttpError(403, 'You can only delete Assistant Chairpersons in your college');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  audit(req, 'user_deleted', 'user', target.id, `assistant ${target.name} <${target.email}>`);
  res.json({ ok: true });
}));

// The Advising Unit administrator and the college chairmen follow advising progress in the reports only:
// no student records, concerns, appointments or course rosters, and they do not add students.
app.use(['/api/students', '/api/cases', '/api/appointments', '/api/courses'], (req, _res, next) =>
  next(['admin', 'chairman'].includes(req.user.role)
    ? new HttpError(403, 'College Chairpersons and the Advising Unit see advising progress by college, program and faculty, not student records') : undefined));

// ---------- Students ----------
const STUDENT_SELECT = `
  SELECT s.*, p.name AS program_name, p.code AS program_code, c.name AS college_name, c.id AS college_id,
         f.name AS faculty_name, f.phone AS faculty_phone,
         (SELECT COUNT(*) FROM cases k WHERE k.student_id = s.id AND k.status != 'resolved') AS open_cases
    FROM students s
    JOIN programs p ON p.id = s.program_id
    JOIN colleges c ON c.id = p.college_id
    LEFT JOIN users f ON f.id = s.faculty_id`;

function getStudentForUser(user, id) {
  const scope = studentScope(user);
  const s = db.prepare(`${STUDENT_SELECT} WHERE s.id = ? AND ${scope.sql}`).get(id, ...scope.params);
  if (!s) throw new HttpError(404, 'Student not found');
  return s;
}

app.get('/api/students', (req, res) => {
  const scope = studentScope(req.user);
  const where = [scope.sql];
  const params = [...scope.params];
  if (req.query.q) {
    where.push('(s.name LIKE ? OR s.student_no LIKE ? OR s.email LIKE ?)');
    const q = `%${req.query.q}%`;
    params.push(q, q, q);
  }
  if (req.query.program_id) { where.push('s.program_id = ?'); params.push(req.query.program_id); }
  if (req.query.faculty_id) { where.push('s.faculty_id = ?'); params.push(req.query.faculty_id); }
  if (req.query.needs_help === '1') where.push("EXISTS (SELECT 1 FROM cases k WHERE k.student_id = s.id AND k.status != 'resolved')");
  res.json(db.prepare(`${STUDENT_SELECT} WHERE ${where.join(' AND ')} ORDER BY s.name LIMIT 1000`).all(...params));
});

// University-wide lookup so a course teacher can find any student; returns no contact details.
app.get('/api/students/lookup', h((req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  res.json(db.prepare(`
    SELECT s.id, s.student_no, s.name, p.code AS program_code, p.name AS program_name, c.name AS college_name,
           f.name AS faculty_name, s.faculty_id
      FROM students s JOIN programs p ON p.id = s.program_id JOIN colleges c ON c.id = p.college_id
      LEFT JOIN users f ON f.id = s.faculty_id
     WHERE s.student_no LIKE ? OR s.name LIKE ? ORDER BY s.student_no = ? DESC, s.name LIMIT 20`)
    .all(`${q}%`, `%${q}%`, q));
}));

app.get('/api/students/:id', h((req, res) => {
  const student = getStudentForUser(req.user, req.params.id);
  audit(req, 'student_viewed', 'student', student.id, student.student_no);
  const cases = db.prepare(`
    SELECT k.*, u.name AS raised_by_name FROM cases k LEFT JOIN users u ON u.id = k.raised_by
     WHERE k.student_id = ? ORDER BY k.created_at DESC`).all(student.id);
  const contacts = db.prepare(`
    SELECT ct.*, u.name AS user_name FROM contacts ct JOIN cases k ON k.id = ct.case_id
      LEFT JOIN users u ON u.id = ct.user_id WHERE k.student_id = ? ORDER BY ct.created_at DESC`).all(student.id);
  const appointments = db.prepare(`
    SELECT a.*, u.name AS faculty_name, k.reason AS case_reason FROM appointments a JOIN cases k ON k.id = a.case_id
      LEFT JOIN users u ON u.id = a.faculty_id WHERE k.student_id = ? ORDER BY a.scheduled_at DESC`).all(student.id);
  res.json({ ...student, cases, contacts, appointments });
}));

/** Resolve which faculty a new/imported student belongs to. */
function facultyFor(user, requestedId) {
  if (user.role === 'faculty') return user;
  if (!requestedId) throw new HttpError(400, 'Choose the faculty member these students are assigned to');
  const f = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'faculty' AND pending = 0").get(Number(requestedId));
  if (!f) throw new HttpError(400, 'Unknown faculty member');
  if (user.role === 'assistant' && f.college_id !== user.college_id) throw new HttpError(403, 'That faculty member is not in your college');
  return f;
}

/**
 * Match a program from a sheet's Major/Program and Department text, ignoring case, spacing and Arabic letter forms.
 * Falls back to a unique partial match ("Bachelor of Computer Science" -> "Computer Science").
 */
function matchProgram(programs, ...values) {
  for (const v of values) {
    const n = norm(v);
    if (!n) continue;
    const exact = programs.filter((p) => norm(p.code) === n || programNames(p).includes(n));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) continue;
    const partial = programs.filter((p) => programNames(p).some((pn) => pn.length > 3 && n.length > 3 && (n.includes(pn) || pn.includes(n))));
    if (partial.length === 1) return partial[0];
  }
  return null;
}

/** A program's name and other names, normalised for matching. */
const programNames = (p) => [p.name, ...splitAliases(p.aliases)].map(norm).filter(Boolean);

/** Optional details a university export may carry, ready for the students table. */
const sheetExtras = (row) => [
  str(row.campus, 100), str(row.program, 200), str(row.department, 200),
  str(row.earned_hours, 20), str(row.gpa, 20), str(row.status, 100),
];
const EXTRA_COLS = 'campus, major, department, earned_hours, gpa, academic_status';
const EXTRA_UPDATE = `campus = COALESCE(?, campus), major = COALESCE(?, major), department = COALESCE(?, department),
  earned_hours = COALESCE(?, earned_hours), gpa = COALESCE(?, gpa), academic_status = COALESCE(?, academic_status)`;
const SHEET_TYPES = /\.(xlsx|xlsm|xls|ods|csv|tsv|txt|htm|html|pdf)$/i;
const SHEET_TYPES_MESSAGE = 'Upload an Excel file (.xlsx or .xls), a PDF, a CSV file, or a web page export (.html)';

app.post('/api/students', h((req, res) => {
  required(req.body, 'student_no', 'name', 'program_id');
  const faculty = facultyFor(req.user, req.body.faculty_id);
  const program = db.prepare('SELECT * FROM programs WHERE id = ?').get(Number(req.body.program_id));
  if (!program || program.college_id !== faculty.college_id) throw new HttpError(400, "Program must belong to the faculty member's college");
  if (req.user.role === 'assistant' && program.id !== req.user.program_id) throw new HttpError(403, 'You can only add students to your program');
  try {
    const r = db.prepare(`INSERT INTO students (student_no, name, email, phone, level, program_id, faculty_id)
                          VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(str(req.body.student_no, 40), str(req.body.name, 200), str(req.body.email, 200), str(req.body.phone, 40),
        str(req.body.level, 20), program.id, faculty.id);
    audit(req, 'student_created', 'student', r.lastInsertRowid, str(req.body.student_no, 40));
    res.status(201).json(getStudentForUser(req.user, r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'A student with that ID already exists');
    throw e;
  }
}));

app.put('/api/students/:id', h((req, res) => {
  const s = getStudentForUser(req.user, req.params.id);
  const b = req.body;
  let facultyId = s.faculty_id;
  if (b.faculty_id && Number(b.faculty_id) !== s.faculty_id) {
    if (req.user.role === 'faculty') throw new HttpError(403, "Only the program's Assistant Chairperson can reassign students");
    const f = facultyFor(req.user, b.faculty_id);
    if (f.college_id !== s.college_id) throw new HttpError(400, "Faculty must be in the student's college");
    facultyId = f.id;
  }
  db.prepare(`UPDATE students SET name = COALESCE(?, name), email = COALESCE(?, email), phone = COALESCE(?, phone),
               level = COALESCE(?, level), faculty_id = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(str(b.name, 200), str(b.email, 200), str(b.phone, 40), str(b.level, 20), facultyId, s.id);
  audit(req, facultyId !== s.faculty_id ? 'student_reassigned' : 'student_updated', 'student', s.id,
    facultyId !== s.faculty_id ? `${s.student_no} advisor ${s.faculty_id ?? 'none'} -> ${facultyId}` : s.student_no);
  res.json(getStudentForUser(req.user, s.id));
}));

app.delete('/api/students/:id', allow('admin', 'faculty'), h((req, res) => {
  const s = getStudentForUser(req.user, req.params.id);
  db.prepare('DELETE FROM students WHERE id = ?').run(s.id);
  audit(req, 'student_deleted', 'student', s.id, `${s.student_no} ${s.name}`);
  res.json({ ok: true });
}));

app.post('/api/students/upload', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new HttpError(400, SHEET_TYPES_MESSAGE);
  const name = req.file.originalname || '';
  if (!SHEET_TYPES.test(name)) throw new HttpError(400, SHEET_TYPES_MESSAGE);
  let parsed;
  try {
    parsed = await parseStudentSheet(req.file.buffer, name);
  } catch (e) {
    throw new HttpError(400, `Could not read the file: ${e.message}`);
  }
  // The university's advising report names its advisor at the top. A faculty member may only import their own list;
  // an assistant chairman who chose no advisor gets the one named in the file.
  const sheetAdvisor = parsed.advisor;
  const sheetEmail = sheetAdvisor?.email?.toLowerCase();
  const warnings = [];
  let requestedFaculty = req.body.faculty_id;
  if (req.user.role === 'faculty' && sheetEmail && sheetEmail !== req.user.email.toLowerCase()) {
    throw new HttpError(400, `This list belongs to the advisor ${sheetAdvisor.email}, not to you. Upload your own advising list, or ask your Assistant Chairperson to import this one.`);
  }
  if (req.user.role !== 'faculty' && !requestedFaculty && sheetEmail) {
    const named = db.prepare("SELECT id FROM users WHERE email = ? AND role = 'faculty' AND pending = 0 AND active = 1").get(sheetEmail);
    if (!named) throw new HttpError(400, `This list belongs to ${sheetAdvisor.email}, who has no active faculty account. Add them under Faculty (or approve their registration) first, or choose the advisor yourself.`);
    requestedFaculty = named.id;
  }
  const faculty = facultyFor(req.user, requestedFaculty);
  if (sheetEmail && faculty.email.toLowerCase() !== sheetEmail) {
    warnings.push(`The file names ${sheetAdvisor.email} as the advisor, but these students will be assigned to ${faculty.name}.`);
  }
  const collegePrograms = db.prepare('SELECT * FROM programs WHERE college_id = ?').all(faculty.college_id);
  const ownProgram = collegePrograms.find((p) => p.id === faculty.program_id) ?? null;
  // Lists without a Major/Program column: the chosen program, else the assistant's own, else the college's only one,
  // else the program the advisor block names, else the advisor's own program.
  const advisorProgram = sheetAdvisor?.department ? (matchProgram(collegePrograms, sheetAdvisor.department) ?? ownProgram) : null;
  const defaultProgram = (req.body.program_id ? db.prepare('SELECT * FROM programs WHERE id = ?').get(Number(req.body.program_id))
    : req.user.role === 'assistant' ? collegePrograms.find((p) => p.id === req.user.program_id) ?? null
      : collegePrograms.length === 1 ? collegePrograms[0] : null) ?? advisorProgram ?? ownProgram;
  // A row naming the same department as the advisor block belongs to the advisor's program, even when the
  // university's department name differs from the program's name here ("Health Informatics" for HIMT).
  const sameAsAdvisor = (v) => advisorProgram && norm(v) && norm(v) === norm(sheetAdvisor.department);

  const dryRun = req.body.dry_run === 'true' || req.body.dry_run === true;
  const summary = {
    total: parsed.rows.length, created: 0, updated: 0, skipped: 0, errors: [], dry_run: dryRun, warnings,
    advisor: { id: faculty.id, name: faculty.name, email: faculty.email },
    sheet_advisor: sheetAdvisor ? {
      email: sheetAdvisor.email ?? null, college: sheetAdvisor.college ?? null, department: sheetAdvisor.department ?? null,
      current_term: sheetAdvisor.current_term ?? null, program: advisorProgram ? advisorProgram.code : null,
    } : null,
  };
  const seen = new Set();

  const findStudent = db.prepare('SELECT * FROM students WHERE student_no = ?');
  const insert = db.prepare(`INSERT INTO students (student_no, name, email, phone, level, program_id, faculty_id, ${EXTRA_COLS})
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const update = db.prepare(`UPDATE students SET name = ?, email = COALESCE(?, email), phone = COALESCE(?, phone),
                             level = COALESCE(?, level), program_id = ?, ${EXTRA_UPDATE}, updated_at = datetime('now') WHERE id = ?`);

  const run = () => {
    for (const row of parsed.rows) {
      const fail = (msg) => { summary.skipped++; summary.errors.push({ row: row._row, student_no: row.student_no || '', message: msg }); };
      const no = str(row.student_no, 40);
      if (!no) { fail('Student ID is empty'); continue; }
      if (!str(row.name)) { fail('Name is empty'); continue; }
      if (seen.has(no.toLowerCase())) { fail('Duplicate Student ID in this file'); continue; }
      seen.add(no.toLowerCase());

      const named = row.program || row.department;
      const program = named
        ? matchProgram(collegePrograms, row.program, row.department) ?? (sameAsAdvisor(row.department) || sameAsAdvisor(row.program) ? advisorProgram : null)
        : defaultProgram;
      if (!program) {
        fail(!ownProgram && sheetAdvisor
          ? `${faculty.name} has no program yet, and "${named || sheetAdvisor.department || 'this department'}" is not a program name here. Ask the College Chairperson to set ${faculty.name}'s program under Faculty, then upload again`
          : named
            ? `"${named}" does not match a program in ${faculty.college_name || 'this college'}. Add it under Colleges and programs, or fix the name in the file`
            : 'No Major for this student, and the program could not be worked out. Choose the advisor\'s program under Faculty, or add a Major to the file');
        continue;
      }
      if (program.college_id !== faculty.college_id) { fail('Program is not in this college'); continue; }
      if (req.user.role === 'assistant' && program.id !== req.user.program_id) { fail('Program is not yours'); continue; }

      const existing = findStudent.get(no);
      if (existing && existing.faculty_id && existing.faculty_id !== faculty.id) {
        fail("Already assigned to another faculty member (ask the program's Assistant Chairperson to reassign)");
        continue;
      }
      if (dryRun) { existing ? summary.updated++ : summary.created++; continue; }
      if (existing) {
        update.run(str(row.name, 200), str(row.email, 200), str(row.phone, 40), str(row.level, 20), program.id, ...sheetExtras(row), existing.id);
        if (!existing.faculty_id) db.prepare('UPDATE students SET faculty_id = ? WHERE id = ?').run(faculty.id, existing.id);
        summary.updated++;
      } else {
        insert.run(no, str(row.name, 200), str(row.email, 200), str(row.phone, 40), str(row.level, 20), program.id, faculty.id, ...sheetExtras(row));
        summary.created++;
      }
    }
  };
  if (dryRun) run(); else tx(run);
  if (!dryRun) audit(req, 'advisees_uploaded', 'file', null, `${name}: ${summary.created} added, ${summary.updated} updated, ${summary.skipped} skipped`);
  res.json(summary);
}));

// ---------- Cases (concerns raised about a student) ----------
// Any faculty member who teaches a student may raise a concern; the student's advisor
// (students.faculty_id) handles it. Raisers outside the advisor's scope get a status-only view.
export const CATEGORIES = {
  low_marks: 'Low marks', failed: 'Failed', absences: 'Absences',
  missing_work: 'Missing work', behaviour: 'Behaviour', other: 'Other',
};

const CASE_SELECT = `
  SELECT k.*, s.name AS student_name, s.student_no, s.phone AS student_phone, s.email AS student_email,
         s.program_id AS student_program_id, s.faculty_id AS advisor_id,
         p.code AS program_code, c.name AS college_name, u.name AS raised_by_name, f.name AS faculty_name,
         (SELECT MIN(a.scheduled_at) FROM appointments a WHERE a.case_id = k.id AND a.status = 'scheduled') AS next_appointment
    FROM cases k
    JOIN students s ON s.id = k.student_id
    JOIN programs p ON p.id = s.program_id
    JOIN colleges c ON c.id = p.college_id
    LEFT JOIN users u ON u.id = k.raised_by
    LEFT JOIN users f ON f.id = s.faculty_id`;

function inScope(user, k) {
  if (user.role === 'admin') return true;
  if (user.role === 'assistant') return k.student_program_id === user.program_id;
  return k.advisor_id === user.id;
}

const LIMITED_FIELDS = ['id', 'student_id', 'student_name', 'student_no', 'program_code', 'college_name', 'course', 'marks',
  'reason', 'category', 'priority', 'status', 'raised_by', 'raised_by_name', 'faculty_name', 'next_appointment', 'created_at', 'updated_at'];

/** Full row for those who handle the case; status-only view for the course teacher who raised it. */
function shapeCase(user, k) {
  if (inScope(user, k)) return { ...k, limited: false };
  return { ...Object.fromEntries(LIMITED_FIELDS.map((f) => [f, k[f]])), limited: true };
}

/** A case the user handles (advisor, program assistant admin, admin). */
function getCaseForUser(user, id) {
  const scope = studentScope(user);
  const k = db.prepare(`${CASE_SELECT} WHERE k.id = ? AND ${scope.sql}`).get(id, ...scope.params);
  if (!k) throw new HttpError(404, 'Case not found');
  return k;
}

/** A case the user handles or raised. */
function readCase(user, id) {
  const scope = studentScope(user);
  const k = db.prepare(`${CASE_SELECT} WHERE k.id = ? AND (${scope.sql} OR k.raised_by = ?)`).get(id, ...scope.params, user.id);
  if (!k) throw new HttpError(404, 'Case not found');
  return k;
}

app.get('/api/cases', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.raised === '1') {
    where.push('k.raised_by = ?');
    params.push(req.user.id);
  } else {
    const scope = studentScope(req.user);
    where.push(scope.sql);
    params.push(...scope.params);
  }
  if (req.query.status) { where.push('k.status = ?'); params.push(req.query.status); }
  else if (req.query.active === '1') where.push("k.status != 'resolved'");
  if (req.query.student_id) { where.push('k.student_id = ?'); params.push(req.query.student_id); }
  if (req.query.program_id) { where.push('s.program_id = ?'); params.push(req.query.program_id); }
  if (req.query.college_id) { where.push('p.college_id = ?'); params.push(req.query.college_id); }
  if (req.query.advisor_id === 'none') where.push('s.faculty_id IS NULL');
  else if (req.query.advisor_id) { where.push('s.faculty_id = ?'); params.push(req.query.advisor_id); }
  if (req.query.waiting_long === '1') where.push("k.status = 'open' AND k.created_at < datetime('now', '-7 days')");
  const rows = db.prepare(`${CASE_SELECT} WHERE ${where.join(' AND ')}
    ORDER BY CASE k.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, k.created_at DESC LIMIT 500`).all(...params);
  res.json(rows.map((k) => shapeCase(req.user, k)));
});

app.get('/api/cases/:id', h((req, res) => {
  const k = readCase(req.user, req.params.id);
  audit(req, 'concern_viewed', 'case', k.id, k.student_no);
  if (!inScope(req.user, k)) return res.json(shapeCase(req.user, k));
  const contacts = db.prepare(`SELECT ct.*, u.name AS user_name FROM contacts ct LEFT JOIN users u ON u.id = ct.user_id
                                WHERE ct.case_id = ? ORDER BY ct.created_at DESC`).all(k.id);
  const appointments = db.prepare(`SELECT a.*, u.name AS faculty_name FROM appointments a LEFT JOIN users u ON u.id = a.faculty_id
                                    WHERE a.case_id = ? ORDER BY a.scheduled_at DESC`).all(k.id);
  res.json({ ...shapeCase(req.user, k), contacts, appointments });
}));

function caseInput(body) {
  const category = body.category;
  if (!CATEGORIES[category]) throw new HttpError(400, 'Choose a reason');
  if (category === 'other' && !str(body.reason)) throw new HttpError(400, 'Describe the problem');
  const priority = ['low', 'normal', 'high'].includes(body.priority) ? body.priority : category === 'failed' ? 'high' : 'normal';
  return { category, priority, reason: str(body.reason, 2000) || CATEGORIES[category] };
}

const insertCase = db.prepare(`INSERT INTO cases (student_id, raised_by, course_id, course, marks, category, reason, priority)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

app.post('/api/cases', h((req, res) => {
  required(req.body, 'student_id', 'category');
  const input = caseInput(req.body);
  const s = db.prepare('SELECT id FROM students WHERE id = ?').get(Number(req.body.student_id));
  if (!s) throw new HttpError(404, 'Student not found');
  const course = req.body.course_id ? getCourseForUser(req.user, req.body.course_id) : null;
  const r = insertCase.run(s.id, req.user.id, course?.id ?? null, str(req.body.course, 120) || (course ? courseLabel(course) : null),
    str(req.body.marks, 40), input.category, input.reason, input.priority);
  audit(req, 'concern_raised', 'case', r.lastInsertRowid, `student ${s.id} ${input.category}`);
  res.status(201).json(shapeCase(req.user, readCase(req.user, r.lastInsertRowid)));
}));

// Several students from one course at once (e.g. everyone who failed a midterm).
app.post('/api/cases/bulk', h((req, res) => {
  required(req.body, 'course_id', 'category');
  const ids = Array.isArray(req.body.student_ids) ? req.body.student_ids.map(Number).filter(Boolean) : [];
  if (!ids.length) throw new HttpError(400, 'Select at least one student');
  if (ids.length > 300) throw new HttpError(400, 'Select at most 300 students at a time');
  const input = caseInput(req.body);
  const course = getCourseForUser(req.user, req.body.course_id);
  const enrolled = db.prepare('SELECT 1 FROM enrollments WHERE course_id = ? AND student_id = ?');
  const active = db.prepare("SELECT 1 FROM cases WHERE student_id = ? AND course_id = ? AND status != 'resolved'");
  const result = { created: 0, skipped: [] };
  tx(() => {
    for (const id of [...new Set(ids)]) {
      if (!enrolled.get(course.id, id)) { result.skipped.push({ student_id: id, message: 'Not in this course' }); continue; }
      if (active.get(id, course.id)) { result.skipped.push({ student_id: id, message: 'Already has an open concern for this course' }); continue; }
      insertCase.run(id, req.user.id, course.id, courseLabel(course), str(req.body.marks, 40), input.category, input.reason, input.priority);
      result.created++;
    }
  });
  audit(req, 'concerns_raised_bulk', 'course', course.id, `${result.created} raised, ${result.skipped.length} skipped`);
  res.status(201).json(result);
}));

app.put('/api/cases/:id', h((req, res) => {
  const k = getCaseForUser(req.user, req.params.id);
  const b = req.body;
  if (b.status && !['open', 'scheduled', 'resolved'].includes(b.status)) throw new HttpError(400, 'Unknown status');
  if (b.priority && !['low', 'normal', 'high'].includes(b.priority)) throw new HttpError(400, 'Unknown priority');
  db.prepare(`UPDATE cases SET status = COALESCE(?, status), priority = COALESCE(?, priority), course = COALESCE(?, course),
               marks = COALESCE(?, marks), reason = COALESCE(?, reason), updated_at = datetime('now') WHERE id = ?`)
    .run(b.status || null, b.priority || null, str(b.course, 120), str(b.marks, 40), str(b.reason, 2000), k.id);
  audit(req, 'concern_updated', 'case', k.id, b.status ? `status ${b.status}` : null);
  res.json(getCaseForUser(req.user, k.id));
}));

app.post('/api/cases/:id/contacts', h((req, res) => {
  const k = getCaseForUser(req.user, req.params.id);
  if (!['reached', 'no_answer', 'left_message', 'wrong_number'].includes(req.body.outcome)) throw new HttpError(400, 'Choose a call outcome');
  db.prepare('INSERT INTO contacts (case_id, user_id, outcome, note) VALUES (?, ?, ?, ?)')
    .run(k.id, req.user.id, req.body.outcome, str(req.body.note, 1000));
  audit(req, 'call_logged', 'case', k.id, req.body.outcome);
  res.status(201).json({ ok: true });
}));

// ---------- Appointments ----------
const APPT_SELECT = `
  SELECT a.*, k.reason AS case_reason, k.course, k.marks, k.student_id,
         s.name AS student_name, s.student_no, s.phone AS student_phone, p.code AS program_code, u.name AS faculty_name
    FROM appointments a
    JOIN cases k ON k.id = a.case_id
    JOIN students s ON s.id = k.student_id
    JOIN programs p ON p.id = s.program_id
    LEFT JOIN users u ON u.id = a.faculty_id`;

function getApptForUser(user, id) {
  const scope = studentScope(user);
  const a = db.prepare(`${APPT_SELECT} WHERE a.id = ? AND ${scope.sql}`).get(id, ...scope.params);
  if (!a) throw new HttpError(404, 'Appointment not found');
  return a;
}

function validDate(v) {
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw new HttpError(400, 'Choose a valid date and time');
  return d.toISOString();
}

app.get('/api/appointments', (req, res) => {
  const scope = studentScope(req.user);
  const where = [scope.sql];
  const params = [...scope.params];
  if (req.query.status) { where.push('a.status = ?'); params.push(req.query.status); }
  if (req.query.upcoming === '1') { where.push("a.status = 'scheduled'"); }
  if (req.query.from) { where.push('a.scheduled_at >= ?'); params.push(req.query.from); }
  if (req.query.to) { where.push('a.scheduled_at < ?'); params.push(req.query.to); }
  const order = req.query.upcoming === '1' ? 'ASC' : 'DESC';
  res.json(db.prepare(`${APPT_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.scheduled_at ${order} LIMIT 500`).all(...params));
});

app.get('/api/appointments/:id', h((req, res) => {
  const a = getApptForUser(req.user, req.params.id);
  audit(req, 'appointment_viewed', 'appointment', a.id, a.student_no);
  res.json(a);
}));

app.post('/api/appointments', h((req, res) => {
  required(req.body, 'case_id', 'scheduled_at');
  const k = getCaseForUser(req.user, req.body.case_id);
  if (k.advisor_id !== req.user.id) throw new HttpError(403, "Only the student's advisor can book counselling");
  const mode = ['in_person', 'phone', 'online'].includes(req.body.mode) ? req.body.mode : 'in_person';
  const facultyId = req.user.id;
  const id = tx(() => {
    const r = db.prepare(`INSERT INTO appointments (case_id, faculty_id, scheduled_at, mode, location, notes)
                          VALUES (?, ?, ?, ?, ?, ?)`)
      .run(k.id, facultyId, validDate(req.body.scheduled_at), mode, str(req.body.location, 200), str(req.body.notes, 2000));
    db.prepare("UPDATE cases SET status = 'scheduled', updated_at = datetime('now') WHERE id = ?").run(k.id);
    return r.lastInsertRowid;
  });
  audit(req, 'appointment_booked', 'appointment', id, `case ${k.id}`);
  res.status(201).json(getApptForUser(req.user, id));
}));

app.put('/api/appointments/:id', h((req, res) => {
  const a = getApptForUser(req.user, req.params.id);
  const b = req.body;
  if (b.status && !['scheduled', 'completed', 'cancelled', 'no_show'].includes(b.status)) throw new HttpError(400, 'Unknown status');
  if (b.mode && !['in_person', 'phone', 'online'].includes(b.mode)) throw new HttpError(400, 'Unknown meeting type');
  tx(() => {
    db.prepare(`UPDATE appointments SET scheduled_at = COALESCE(?, scheduled_at), mode = COALESCE(?, mode),
                 location = COALESCE(?, location), notes = COALESCE(?, notes), status = COALESCE(?, status),
                 outcome = COALESCE(?, outcome), updated_at = datetime('now') WHERE id = ?`)
      .run(b.scheduled_at ? validDate(b.scheduled_at) : null, b.mode || null, str(b.location, 200), str(b.notes, 2000),
        b.status || null, str(b.outcome, 4000), a.id);
    if (b.status && b.status !== 'scheduled') {
      // Update the case from its remaining appointments: resolved when counselled and no follow-up wanted.
      const pending = db.prepare("SELECT COUNT(*) n FROM appointments WHERE case_id = ? AND status = 'scheduled'").get(a.case_id).n;
      let status = pending ? 'scheduled' : 'open';
      if (b.status === 'completed' && !b.follow_up && !pending) status = 'resolved';
      db.prepare("UPDATE cases SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, a.case_id);
    }
  });
  audit(req, 'appointment_updated', 'appointment', a.id, b.status ? `status ${b.status}` : 'details');
  res.json(getApptForUser(req.user, a.id));
}));

// ---------- Courses a faculty member teaches, and their rosters ----------
const courseLabel = (c) => `${c.code}${c.section ? ` (${c.section})` : ''} ${c.name}`.trim();

function getCourseForUser(user, id) {
  const c = db.prepare('SELECT c.*, u.name AS teacher_name FROM courses c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.id = ?').get(Number(id));
  if (!c || (user.role !== 'admin' && c.teacher_id !== user.id)) throw new HttpError(404, 'Course not found');
  return c;
}

const COURSE_SELECT = `
  SELECT c.*, u.name AS teacher_name,
         (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS student_count,
         (SELECT COUNT(*) FROM cases k WHERE k.course_id = c.id AND k.status != 'resolved') AS active_concerns
    FROM courses c LEFT JOIN users u ON u.id = c.teacher_id`;

app.get('/api/courses', (req, res) => {
  const all = req.user.role === 'admin' && req.query.all === '1';
  res.json(db.prepare(`${COURSE_SELECT} WHERE ${all ? '1=1' : 'c.teacher_id = ?'} ORDER BY c.code, c.section`)
    .all(...(all ? [] : [req.user.id])));
});

app.post('/api/courses', allow('faculty', 'admin'), h((req, res) => {
  required(req.body, 'code', 'name');
  const teacherId = req.user.role === 'faculty' ? req.user.id : Number(req.body.teacher_id) || req.user.id;
  try {
    const r = db.prepare('INSERT INTO courses (teacher_id, code, name, section) VALUES (?, ?, ?, ?)')
      .run(teacherId, str(req.body.code, 30).toUpperCase(), str(req.body.name, 200), str(req.body.section, 20) || '');
    res.status(201).json(db.prepare(`${COURSE_SELECT} WHERE c.id = ?`).get(r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'You already have this course and section');
    throw e;
  }
}));

app.delete('/api/courses/:id', h((req, res) => {
  const c = getCourseForUser(req.user, req.params.id);
  db.prepare('DELETE FROM courses WHERE id = ?').run(c.id);
  res.json({ ok: true });
}));

app.get('/api/courses/:id/students', h((req, res) => {
  const c = getCourseForUser(req.user, req.params.id);
  const students = db.prepare(`
    SELECT s.id, s.student_no, s.name, p.code AS program_code, col.name AS college_name, s.faculty_id, f.name AS faculty_name,
           (SELECT COUNT(*) FROM cases k WHERE k.student_id = s.id AND k.course_id = ? AND k.status != 'resolved') AS active_concerns
      FROM enrollments e
      JOIN students s ON s.id = e.student_id
      JOIN programs p ON p.id = s.program_id
      JOIN colleges col ON col.id = p.college_id
      LEFT JOIN users f ON f.id = s.faculty_id
     WHERE e.course_id = ? ORDER BY s.name`).all(c.id, c.id);
  res.json({ course: { ...c, label: courseLabel(c) }, students });
}));

app.post('/api/courses/:id/students', h((req, res) => {
  const c = getCourseForUser(req.user, req.params.id);
  required(req.body, 'student_no');
  const s = db.prepare('SELECT id FROM students WHERE student_no = ?').get(str(req.body.student_no, 40));
  if (!s) throw new HttpError(404, 'No student with that ID. Upload a roster with Name and Program to add new students.');
  db.prepare('INSERT OR IGNORE INTO enrollments (course_id, student_id) VALUES (?, ?)').run(c.id, s.id);
  res.status(201).json({ ok: true });
}));

app.delete('/api/courses/:id/students/:studentId', h((req, res) => {
  const c = getCourseForUser(req.user, req.params.id);
  db.prepare('DELETE FROM enrollments WHERE course_id = ? AND student_id = ?').run(c.id, Number(req.params.studentId));
  res.json({ ok: true });
}));

app.post('/api/courses/:id/upload', upload.single('file'), h(async (req, res) => {
  const course = getCourseForUser(req.user, req.params.id);
  if (!req.file) throw new HttpError(400, SHEET_TYPES_MESSAGE);
  const name = req.file.originalname || '';
  if (!SHEET_TYPES.test(name)) throw new HttpError(400, SHEET_TYPES_MESSAGE);
  let parsed;
  try {
    parsed = await parseStudentSheet(req.file.buffer, name, { requireName: false });
  } catch (e) {
    throw new HttpError(400, `Could not read the file: ${e.message}`);
  }
  const dryRun = req.body.dry_run === 'true';
  const summary = { total: parsed.rows.length, enrolled: 0, already: 0, created: 0, skipped: 0, errors: [], dry_run: dryRun };
  const findStudent = db.prepare('SELECT id FROM students WHERE student_no = ?');
  const isEnrolled = db.prepare('SELECT 1 FROM enrollments WHERE course_id = ? AND student_id = ?');
  const enroll = db.prepare('INSERT OR IGNORE INTO enrollments (course_id, student_id) VALUES (?, ?)');
  const allPrograms = db.prepare('SELECT * FROM programs').all();
  const addStudent = db.prepare(`INSERT INTO students (student_no, name, email, phone, level, program_id, ${EXTRA_COLS})
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const seen = new Set();

  const run = () => {
    for (const row of parsed.rows) {
      const fail = (msg) => { summary.skipped++; summary.errors.push({ row: row._row, student_no: row.student_no || '', message: msg }); };
      const no = str(row.student_no, 40);
      if (!no) { fail('Student ID is empty'); continue; }
      if (seen.has(no.toLowerCase())) { fail('Duplicate Student ID in this file'); continue; }
      seen.add(no.toLowerCase());
      let student = findStudent.get(no);
      if (!student) {
        // Not uploaded by an advisor yet: add them (no advisor) if the sheet says who they are.
        const named = row.program || row.department;
        if (!str(row.name) || !named) { fail('Student not found; add Name and Program (or Major) columns to create them'); continue; }
        const program = matchProgram(allPrograms, row.program, row.department);
        if (!program) { fail(`"${named}" does not match a program; add it under Colleges and programs, or use the program's full name`); continue; }
        if (dryRun) { summary.created++; summary.enrolled++; continue; }
        student = {
          id: addStudent.run(no, str(row.name, 200), str(row.email, 200), str(row.phone, 40), str(row.level, 20), program.id,
            ...sheetExtras(row)).lastInsertRowid,
        };
        summary.created++;
      }
      if (isEnrolled.get(course.id, student.id)) { summary.already++; continue; }
      if (!dryRun) enroll.run(course.id, student.id);
      summary.enrolled++;
    }
  };
  if (dryRun) run(); else tx(run);
  if (!dryRun) audit(req, 'course_roster_uploaded', 'course', course.id, `${name}: ${summary.enrolled} added, ${summary.created} new students`);
  res.json(summary);
}));

// ---------- Activity log (admin) ----------
app.get('/api/audit', allow('admin'), (req, res) => {
  const where = [];
  const params = [];
  if (req.query.user_id) { where.push('user_id = ?'); params.push(Number(req.query.user_id)); }
  if (req.query.action) { where.push('action = ?'); params.push(String(req.query.action)); }
  if (req.query.q) {
    where.push('(user_name LIKE ? OR detail LIKE ? OR action LIKE ? OR entity_id = ?)');
    const q = `%${req.query.q}%`;
    params.push(q, q, q, String(req.query.q));
  }
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const offset = Number(req.query.offset) || 0;
  const rows = db.prepare(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                        ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  // SQLite datetime('now') is UTC without a zone marker.
  res.json(rows.map((r) => ({ ...r, at: `${r.at.replace(' ', 'T')}Z` })));
});

// ---------- Status reports ----------
// Concern counts per group. LEFT JOINs keep groups with no students/concerns at zero.
const COUNTS = `
  COUNT(DISTINCT s.id) AS students,
  COUNT(k.id) AS total,
  COALESCE(SUM(k.status = 'open'), 0) AS open,
  COALESCE(SUM(k.status = 'scheduled'), 0) AS scheduled,
  COALESCE(SUM(k.status = 'resolved'), 0) AS resolved,
  COALESCE(SUM(k.status = 'open' AND k.created_at < datetime('now', '-7 days')), 0) AS waiting_long`;

app.get('/api/reports/colleges', allow('admin', 'chairman'), (req, res) => {
  const own = req.user.role === 'chairman';
  res.json(db.prepare(`
    SELECT c.id, c.name, COUNT(DISTINCT p.id) AS programs, ${COUNTS}
      FROM colleges c
      LEFT JOIN programs p ON p.college_id = c.id
      LEFT JOIN students s ON s.program_id = p.id
      LEFT JOIN cases k ON k.student_id = s.id
     ${own ? 'WHERE c.id = ?' : ''}
     GROUP BY c.id ORDER BY c.name`).all(...(own ? [req.user.college_id ?? -1] : [])));
});

app.get('/api/reports/programs', allow('admin', 'chairman', 'assistant'), h((req, res) => {
  const where = [];
  const params = [];
  if (req.user.role === 'assistant') { where.push('p.id = ?'); params.push(req.user.program_id ?? -1); }
  else if (req.user.role === 'chairman') { where.push('p.college_id = ?'); params.push(req.user.college_id ?? -1); }
  else if (req.query.college_id) { where.push('p.college_id = ?'); params.push(Number(req.query.college_id)); }
  res.json(db.prepare(`
    SELECT p.id, p.name, p.code, p.college_id, c.name AS college_name,
           COUNT(DISTINCT s.faculty_id) AS advisors,
           (SELECT u.name FROM users u WHERE u.role = 'assistant' AND u.program_id = p.id AND u.active = 1 LIMIT 1) AS assistant_name,
           ${COUNTS}
      FROM programs p
      JOIN colleges c ON c.id = p.college_id
      LEFT JOIN students s ON s.program_id = p.id
      LEFT JOIN cases k ON k.student_id = s.id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     GROUP BY p.id ORDER BY c.name, p.name`).all(...params));
}));

app.get('/api/reports/advisors', allow('admin', 'chairman', 'assistant'), h((req, res) => {
  // Admin: every program of a college at once (college_id), or one program. College chairman: the same, within
  // their own college only. Assistant chairman: their own program.
  const { role } = req.user;
  let programId = role === 'assistant' ? req.user.program_id : Number(req.query.program_id);
  let collegeId = role === 'admin' ? Number(req.query.college_id) : 0;
  if (role === 'chairman') {
    const inCollege = programId && db.prepare('SELECT 1 FROM programs WHERE id = ? AND college_id = ?').get(programId, req.user.college_id);
    if (!inCollege) { programId = 0; collegeId = req.user.college_id ?? -1; }
  }
  if (!collegeId && !programId) throw new HttpError(400, 'Choose a program');
  const rows = db.prepare(`
    SELECT s.faculty_id AS id, COALESCE(f.name, 'No advisor assigned') AS name, f.email, f.phone,
           s.program_id, p.code AS program_code, p.name AS program_name, ${COUNTS},
           MIN(CASE WHEN k.status = 'open' THEN k.created_at END) AS oldest_open
      FROM students s
      JOIN programs p ON p.id = s.program_id
      LEFT JOIN users f ON f.id = s.faculty_id
      LEFT JOIN cases k ON k.student_id = s.id
     WHERE ${collegeId ? 'p.college_id = ?' : 's.program_id = ?'}
     GROUP BY s.program_id, s.faculty_id
     ORDER BY p.name, (COALESCE(SUM(k.status = 'open'), 0) + COALESCE(SUM(k.status = 'scheduled'), 0)) DESC, name`)
    .all(collegeId || programId);
  res.json(rows);
}));

// Which programs a user may see reports for: the Advising Unit all, a chairman their college, an assistant their program.
function reportPrograms(user, { collegeId, programId } = {}) {
  const where = [];
  const params = [];
  if (user.role === 'chairman') { where.push('college_id = ?'); params.push(user.college_id ?? -1); }
  if (user.role === 'assistant') { where.push('id = ?'); params.push(user.program_id ?? -1); }
  if (collegeId) { where.push('college_id = ?'); params.push(collegeId); }
  if (programId) { where.push('id = ?'); params.push(programId); }
  return db.prepare(`SELECT id, college_id FROM programs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`).all(...params);
}

app.get('/api/reports/program/:id', allow('admin', 'chairman', 'assistant'), (req, res) => {
  if (!reportPrograms(req.user, { programId: Number(req.params.id) || -1 }).length) throw new HttpError(404, 'Program not found');
  res.json(programReport(Number(req.params.id), periodDays(req.query.days)));
});

// Returns a two-minute link to an Excel report: a whole college (one sheet per program) or one program.
app.post('/api/reports/export', allow('admin', 'chairman', 'assistant'), (req, res) => {
  const programId = Number(req.body.program_id) || 0;
  let collegeId = Number(req.body.college_id) || 0;
  if (req.user.role === 'chairman') collegeId = req.user.college_id ?? -1;
  if (req.user.role === 'assistant') collegeId = 0;
  if (!programId && !collegeId && req.user.role !== 'assistant') throw new HttpError(400, 'Choose a college or program');
  const programs = reportPrograms(req.user, { collegeId, programId });
  if (!programs.length) throw new HttpError(404, 'Program not found');
  const days = periodDays(req.body.days);
  audit(req, 'report_exported', programId ? 'program' : 'college', programId || collegeId, days ? `last ${days} days` : 'all time');
  res.json({ url: `/api/public/report/${signDownload(req.user, { programId, collegeId, days })}` });
});

// ---------- Dashboard ----------
app.get('/api/dashboard', (req, res) => {
  const scope = studentScope(req.user);
  const one = (sql) => db.prepare(sql.replace('$SCOPE', scope.sql)).get(...scope.params).n;
  const now = new Date().toISOString();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const regScope = registrationScope(req.user);
  const stats = {
    password_requests: req.user.role === 'faculty' ? 0 : (() => {
      const rs = resetScope(req.user);
      return db.prepare(`SELECT COUNT(*) n FROM users u WHERE u.reset_requested_at IS NOT NULL AND u.pending = 0 AND ${rs.sql}`).get(...rs.params).n;
    })(),
    registrations_pending: req.user.role === 'faculty' ? 0
      : db.prepare(`SELECT COUNT(*) n FROM users u WHERE u.pending = 1 AND ${regScope.sql}`).get(...regScope.params).n,
    courses: db.prepare('SELECT COUNT(*) n FROM courses WHERE teacher_id = ?').get(req.user.id).n,
    raised_active: db.prepare("SELECT COUNT(*) n FROM cases WHERE raised_by = ? AND status != 'resolved'").get(req.user.id).n,
    students: one('SELECT COUNT(*) n FROM students s WHERE $SCOPE'),
    open_cases: one("SELECT COUNT(*) n FROM cases k JOIN students s ON s.id = k.student_id WHERE $SCOPE AND k.status = 'open'"),
    scheduled_cases: one("SELECT COUNT(*) n FROM cases k JOIN students s ON s.id = k.student_id WHERE $SCOPE AND k.status = 'scheduled'"),
    resolved_cases: one("SELECT COUNT(*) n FROM cases k JOIN students s ON s.id = k.student_id WHERE $SCOPE AND k.status = 'resolved'"),
    upcoming_appointments: db.prepare(`SELECT COUNT(*) n FROM appointments a JOIN cases k ON k.id = a.case_id JOIN students s ON s.id = k.student_id
      WHERE ${scope.sql} AND a.status = 'scheduled' AND a.scheduled_at >= ?`).get(...scope.params, now).n,
    completed_this_month: db.prepare(`SELECT COUNT(*) n FROM appointments a JOIN cases k ON k.id = a.case_id JOIN students s ON s.id = k.student_id
      WHERE ${scope.sql} AND a.status = 'completed' AND a.scheduled_at >= ?`).get(...scope.params, monthStart).n,
  };

  let breakdown = [];
  if (req.user.role === 'admin') {
    breakdown = db.prepare(`
      SELECT c.id, c.name AS label,
             (SELECT COUNT(*) FROM students s JOIN programs p ON p.id = s.program_id WHERE p.college_id = c.id) AS students,
             (SELECT COUNT(*) FROM cases k JOIN students s ON s.id = k.student_id JOIN programs p ON p.id = s.program_id
               WHERE p.college_id = c.id AND k.status != 'resolved') AS active_cases
        FROM colleges c ORDER BY c.name`).all();
  } else if (req.user.role === 'assistant') {
    breakdown = db.prepare(`
      SELECT f.id, f.name AS label,
             (SELECT COUNT(*) FROM students s WHERE s.faculty_id = f.id AND s.program_id = ?) AS students,
             (SELECT COUNT(*) FROM cases k JOIN students s ON s.id = k.student_id
               WHERE s.faculty_id = f.id AND s.program_id = ? AND k.status != 'resolved') AS active_cases
        FROM users f WHERE f.role = 'faculty' AND f.college_id = ? ORDER BY f.name`)
      .all(req.user.program_id ?? -1, req.user.program_id ?? -1, req.user.college_id ?? -1)
      .filter((r) => r.students > 0);
  }
  res.json({ stats, breakdown });
});

// ---------- Errors ----------
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

// ---------- Web app ----------
// The exported web build (npx expo export -p web) is served from the same address as the API.
const WEB_DIR = path.resolve(process.env.WEB_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../mobile/dist'));
const WEB_INDEX = path.join(WEB_DIR, 'index.html');
if (fs.existsSync(WEB_INDEX)) {
  app.use(express.static(WEB_DIR, { index: false, maxAge: '1h' }));
  app.get('/{*page}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(WEB_INDEX);
  });
}
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 5 MB' : err.message });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
});

ensureAdmin();
const PORT = Number(process.env.PORT || 4000);
// HOST=127.0.0.1 when a reverse proxy (Caddy, nginx) on the same machine handles HTTPS.
const HOST = process.env.HOST || '0.0.0.0';

// Built-in HTTPS, for a machine with no reverse proxy (such as the campus Windows PC): a .pfx certificate from
// the university IT office (HTTPS_PFX, HTTPS_PFX_PASSPHRASE), or a PEM certificate and key (HTTPS_CERT, HTTPS_KEY).
function tlsOptions() {
  const { HTTPS_PFX, HTTPS_PFX_PASSPHRASE, HTTPS_CERT, HTTPS_KEY } = process.env;
  if (HTTPS_PFX) return { pfx: fs.readFileSync(HTTPS_PFX), passphrase: HTTPS_PFX_PASSPHRASE || undefined };
  if (HTTPS_CERT || HTTPS_KEY) {
    if (!HTTPS_CERT || !HTTPS_KEY) throw new Error('Set both HTTPS_CERT and HTTPS_KEY, or neither');
    return { cert: fs.readFileSync(HTTPS_CERT), key: fs.readFileSync(HTTPS_KEY) };
  }
  return null;
}
const tls = tlsOptions();
const scheme = tls ? 'https' : 'http';
const server = tls ? https.createServer(tls, app) : http.createServer(app);
server.listen(PORT, HOST, () => {
  const lan = HOST === '0.0.0.0' && Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  console.log(`Counselling API listening on ${scheme}://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${lan ? ` and ${scheme}://${lan.address}:${PORT}` : ''}`);
  console.log(fs.existsSync(WEB_INDEX) ? `Web app served from ${WEB_DIR}` : 'No web build found; run "npx expo export -p web" in mobile/ to serve the web app');
});

// With HTTPS on, HTTP_REDIRECT_PORT (usually 80) sends people who type the plain http:// address to https://.
const REDIRECT_PORT = Number(process.env.HTTP_REDIRECT_PORT || 0);
if (tls && REDIRECT_PORT) {
  http.createServer((req, res) => {
    const host = String(req.headers.host || 'localhost').replace(/:\d+$/, '');
    res.writeHead(301, { Location: `https://${host}${PORT === 443 ? '' : `:${PORT}`}${req.url || '/'}` });
    res.end();
  }).listen(REDIRECT_PORT, HOST, () => console.log(`Plain http on port ${REDIRECT_PORT} redirects to https`));
}
