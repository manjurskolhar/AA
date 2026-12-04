import '../helpers/env.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { publicUser, signToken, studentScope, allow, requireAuth, HttpError } from '../../src/auth.js';
import { db } from '../../src/db.js';

const id = db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES ('U', 'u@x.edu', 'HASH', 'faculty')").run().lastInsertRowid;
const user = () => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

/** Run requireAuth with a given Authorization header and path; resolves to the error (or null). */
const runAuth = (authorization, path = '/students') =>
  new Promise((resolve) => requireAuth({ headers: authorization ? { authorization } : {}, path }, {}, (err) => resolve(err || null)));

describe('publicUser', () => {
  it('never exposes the password hash or token version', () => {
    const pub = publicUser({ ...user(), must_change_password: 1 });
    assert.equal(pub.password_hash, undefined);
    assert.equal(pub.token_version, undefined);
    assert.equal(pub.must_change_password, true);
    assert.equal(pub.active, true);
  });
  it('returns null for no user', () => assert.equal(publicUser(null), null));
});

describe('studentScope', () => {
  it('admin sees everything', () => assert.deepEqual(studentScope({ role: 'admin' }), { sql: '1=1', params: [] }));
  it('assistant sees their program', () => assert.deepEqual(studentScope({ role: 'assistant', program_id: 3 }), { sql: 's.program_id = ?', params: [3] }));
  it('assistant with no program sees nothing', () => assert.deepEqual(studentScope({ role: 'assistant', program_id: null }).params, [-1]));
  it('faculty see their advisees', () => assert.deepEqual(studentScope({ role: 'faculty', id: 9 }), { sql: 's.faculty_id = ?', params: [9] }));
});

describe('allow', () => {
  it('lets listed roles through and blocks others with 403', () => {
    let err;
    allow('admin')({ user: { role: 'admin' } }, {}, (e) => { err = e; });
    assert.equal(err, undefined);
    allow('admin', 'assistant')({ user: { role: 'faculty' } }, {}, (e) => { err = e; });
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 403);
  });
});

describe('requireAuth', () => {
  it('accepts a valid token', async () => {
    assert.equal(await runAuth(`Bearer ${signToken(user())}`), null);
  });
  it('rejects a missing, malformed, forged or expired token', async () => {
    assert.equal((await runAuth(null)).status, 401);
    assert.equal((await runAuth('Basic abc')).status, 401);
    assert.equal((await runAuth('Bearer not.a.token')).status, 401);
    const forged = jwt.sign({ sub: id, role: 'admin', ver: 0 }, 'some-other-secret');
    assert.equal((await runAuth(`Bearer ${forged}`)).status, 401);
    const expired = jwt.sign({ sub: id, role: 'faculty', ver: 0 }, process.env.JWT_SECRET, { expiresIn: -10 });
    assert.equal((await runAuth(`Bearer ${expired}`)).status, 401);
  });
  it('rejects a token issued before the token version was bumped', async () => {
    const token = signToken(user());
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(id);
    const err = await runAuth(`Bearer ${token}`);
    assert.equal(err.status, 401);
    assert.match(err.message, /signed out/);
    assert.equal(await runAuth(`Bearer ${signToken(user())}`), null);
  });
  it('rejects deactivated accounts', async () => {
    const token = signToken(user());
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id);
    assert.equal((await runAuth(`Bearer ${token}`)).status, 401);
    db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(id);
  });
  it('allows only /me and /me/password while a password change is pending', async () => {
    db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(id);
    const token = `Bearer ${signToken(user())}`;
    assert.equal((await runAuth(token, '/students')).status, 403);
    assert.equal(await runAuth(token, '/me'), null);
    assert.equal(await runAuth(token, '/me/password'), null);
    db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(id);
  });
  it('takes the role from the database, not from the token', async () => {
    const token = jwt.sign({ sub: id, role: 'admin', ver: user().token_version }, process.env.JWT_SECRET);
    const req = { headers: { authorization: `Bearer ${token}` }, path: '/x' };
    await new Promise((r) => requireAuth(req, {}, r));
    assert.equal(req.user.role, 'faculty');
  });
});
