import '../helpers/env.js';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearLoginFailures, corsOptions, loginLockedFor, passwordProblem, rateLimit, recordLoginFailure, securityHeaders, audit,
} from '../../src/security.js';
import { db } from '../../src/db.js';

describe('passwordProblem', () => {
  const cases = [
    ['', 'at least 8 characters'],
    ['abc123', 'at least 8 characters'],
    ['abcdefgh', 'letters and numbers'],
    ['12345678', 'letters and numbers'],
    ['Password', 'letters and numbers'],
    ['admin123', 'too common'],
    ['ADMIN123', 'too common'],
    ['changeme123!', 'too common'],
    ['x'.repeat(129) + '1', 'too long'],
  ];
  for (const [pw, expected] of cases) {
    it(`rejects ${JSON.stringify(pw.length > 20 ? pw.slice(0, 10) + '...' : pw)} (${expected})`, () => {
      assert.match(passwordProblem(pw) || '', new RegExp(expected));
    });
  }
  it('rejects a password containing the email name', () => {
    assert.match(passwordProblem('faisal2026x', 'faisal@university.edu'), /email name/);
    assert.match(passwordProblem('FAISAL2026x', 'Faisal@university.edu'), /email name/);
  });
  it('ignores very short email names', () => {
    assert.equal(passwordProblem('ali12345x', 'ali@university.edu'), null);
  });
  it('accepts good passwords', () => {
    for (const pw of ['Advising2026x', 'blue7horse', 'a1b2c3d4', 'long passphrase 42']) assert.equal(passwordProblem(pw, 'someone@u.edu'), null, pw);
  });
  it('handles null and numbers without throwing', () => {
    assert.ok(passwordProblem(null));
    assert.ok(passwordProblem(undefined));
    assert.ok(passwordProblem(12345678));
  });
});

describe('login lockout', () => {
  const email = 'Lock.Test@University.edu';
  beforeEach(() => clearLoginFailures(email));

  it('is not locked after 4 failures, locked after the 5th', () => {
    for (let i = 0; i < 4; i++) assert.equal(recordLoginFailure(email), false);
    assert.equal(loginLockedFor(email), 0);
    assert.equal(recordLoginFailure(email), true);
    const mins = loginLockedFor(email);
    assert.ok(mins >= 14 && mins <= 15, `locked for ${mins} min`);
  });
  it('is case-insensitive on the email', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(email.toUpperCase());
    assert.ok(loginLockedFor(email.toLowerCase()) > 0);
  });
  it('clears after a successful sign-in', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(email);
    clearLoginFailures(email);
    assert.equal(loginLockedFor(email), 0);
  });
  it('does not lock other accounts', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(email);
    assert.equal(loginLockedFor('someone.else@university.edu'), 0);
  });
});

/** Minimal Express-like req/res pair for middleware tests. */
function mock({ ip = '10.0.0.1', path = '/api/x', secure = false } = {}) {
  const headers = {};
  const res = {
    statusCode: 200, body: undefined, headers,
    setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
    removeHeader: (k) => { delete headers[k.toLowerCase()]; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return { req: { ip, path, secure }, res };
}

describe('rateLimit', () => {
  it('allows max requests per window, then answers 429 with Retry-After', () => {
    const limiter = rateLimit({ windowMs: 60_000, max: 3, message: 'slow down' });
    let passed = 0;
    for (let i = 0; i < 3; i++) { const { req, res } = mock({ ip: '10.1.1.1' }); limiter(req, res, () => passed++); }
    assert.equal(passed, 3);
    const { req, res } = mock({ ip: '10.1.1.1' });
    limiter(req, res, () => passed++);
    assert.equal(passed, 3);
    assert.equal(res.statusCode, 429);
    assert.deepEqual(res.body, { error: 'slow down' });
    assert.ok(Number(res.headers['retry-after']) > 0);
  });
  it('counts each client address separately', () => {
    const limiter = rateLimit({ windowMs: 60_000, max: 1, message: 'x' });
    let passed = 0;
    for (const ip of ['10.2.0.1', '10.2.0.2', '10.2.0.3']) { const { req, res } = mock({ ip }); limiter(req, res, () => passed++); }
    assert.equal(passed, 3);
  });
  it('starts a new window after it expires', async () => {
    const limiter = rateLimit({ windowMs: 50, max: 1, message: 'x' });
    let passed = 0;
    const call = () => { const { req, res } = mock({ ip: '10.3.0.1' }); limiter(req, res, () => passed++); };
    call(); call();
    assert.equal(passed, 1);
    await new Promise((r) => setTimeout(r, 70));
    call();
    assert.equal(passed, 2);
  });
});

describe('securityHeaders', () => {
  it('marks API responses as never cached and sets hardening headers', () => {
    const { req, res } = mock({ path: '/api/students' });
    let next = false;
    securityHeaders(req, res, () => { next = true; });
    assert.ok(next);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['content-security-policy'], undefined);
    assert.equal(res.headers['strict-transport-security'], undefined);
  });
  it('gives web pages a content security policy that blocks other sites', () => {
    const { req, res } = mock({ path: '/students/1' });
    securityHeaders(req, res, () => {});
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers['cache-control'], undefined);
  });
  it('adds HSTS only over HTTPS', () => {
    const { req, res } = mock({ secure: true });
    securityHeaders(req, res, () => {});
    assert.match(res.headers['strict-transport-security'], /max-age=31536000/);
  });
});

describe('corsOptions', () => {
  const ask = (opts, origin) => new Promise((resolve) => opts.origin(origin, (_e, ok) => resolve(ok)));
  it('allows any origin when CORS_ORIGINS is not set', () => {
    delete process.env.CORS_ORIGINS;
    assert.deepEqual(corsOptions(), { origin: true });
  });
  it('allows only listed origins, and apps with no origin', async () => {
    process.env.CORS_ORIGINS = 'https://a.example.edu, https://b.example.edu';
    const opts = corsOptions();
    assert.equal(await ask(opts, 'https://a.example.edu'), true);
    assert.equal(await ask(opts, 'https://b.example.edu'), true);
    assert.equal(await ask(opts, 'https://evil.example.com'), false);
    assert.equal(await ask(opts, undefined), true);
    delete process.env.CORS_ORIGINS;
  });
});

describe('audit', () => {
  it('records actor, action, target and address', () => {
    audit({ ip: '10.9.9.9', user: { id: 7, name: 'Dr. Test', role: 'faculty' } }, 'student_viewed', 'student', 42, '441000001');
    const row = db.prepare("SELECT * FROM audit_log WHERE action = 'student_viewed' ORDER BY id DESC").get();
    assert.equal(row.user_id, 7);
    assert.equal(row.user_name, 'Dr. Test');
    assert.equal(row.entity_id, '42');
    assert.equal(row.ip, '10.9.9.9');
  });
  it('truncates long details to 500 characters', () => {
    audit({ ip: null, user: null }, 'long_detail', null, null, 'x'.repeat(2000));
    const row = db.prepare("SELECT detail FROM audit_log WHERE action = 'long_detail'").get();
    assert.equal(row.detail.length, 500);
  });
  it('never throws, even with a broken request object', () => {
    assert.doesNotThrow(() => audit({}, 'no_user'));
  });
});
