// Black-box: sign-in, passwords, sessions and lockout, checked only through the HTTP API.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD } from '../helpers/server.js';

let srv, api;
before(async () => { srv = await startServer(); api = client(srv.base); });
after(() => srv.stop());

describe('public endpoints', () => {
  it('health check needs no sign-in', async () => {
    const r = await api.call('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true });
  });
  it('Excel templates download without sign-in and contain no student data', async () => {
    const r = await api.call('GET', '/api/public/template');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /spreadsheetml/);
    assert.ok(!r.body.includes(Buffer.from('Ahmed Hassan')));
    assert.equal((await api.call('GET', '/api/public/roster-template')).status, 200);
  });
  it('every other API path needs a sign-in', async () => {
    for (const p of ['/api/students', '/api/cases', '/api/users', '/api/audit', '/api/me', '/api/reports/colleges', '/api/nothing']) {
      const r = await api.call('GET', p);
      assert.equal(r.status, 401, p);
      assert.equal(r.body.error, 'Please sign in');
    }
  });
});

describe('sign-in', () => {
  it('returns a token and the user without the password hash', async () => {
    const r = await api.login('faisal@university.edu', DEMO_PASSWORD);
    assert.equal(r.status, 200);
    assert.ok(r.body.token);
    assert.equal(r.body.user.role, 'faculty');
    assert.equal(r.body.user.password_hash, undefined);
    assert.equal(r.body.user.token_version, undefined);
  });
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const a = await api.login('huda@university.edu', 'Wrong12345');
    const b = await api.login('nobody@university.edu', 'Wrong12345');
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.error, b.body.error);
  });
  it('rejects missing fields', async () => {
    assert.equal((await api.call('POST', '/api/auth/login', { body: { email: 'faisal@university.edu' } })).status, 400);
    assert.equal((await api.call('POST', '/api/auth/login', { body: {} })).status, 400);
  });
  it('does not accept an SQL injection as an email', async () => {
    const r = await api.login("' OR 1=1 --", 'anything1');
    assert.equal(r.status, 401);
  });
  it('rejects malformed JSON with 400, not a crash', async () => {
    const r = await api.call('POST', '/api/auth/login', { body: '{"email": ', ip: '10.5.5.5' });
    assert.ok([400].includes(r.status), String(r.status));
    assert.equal((await api.call('GET', '/api/health')).status, 200);
  });
  it('rejects bodies over 1 MB', async () => {
    const r = await api.call('POST', '/api/auth/login', { body: { email: 'x'.repeat(1_100_000), password: 'x' } });
    assert.equal(r.status, 413);
  });
});

describe('first administrator (Chairman, Academic Advising Unit)', () => {
  let token;
  it('is created on first start and must choose a new password', async () => {
    const r = await api.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'admin');
    assert.equal(r.body.user.name, 'Chairman, Academic Advising Unit');
    assert.equal(r.body.user.must_change_password, true);
    token = r.body.token;
  });
  it('cannot use anything except /me until the password is changed', async () => {
    assert.equal((await api.call('GET', '/api/me', { token })).status, 200);
    for (const p of ['/api/students', '/api/users', '/api/audit', '/api/dashboard']) {
      const r = await api.call('GET', p, { token });
      assert.equal(r.status, 403, p);
      assert.match(r.body.error, /change your password/);
    }
  });
  it('rejects weak or wrong passwords on change', async () => {
    const change = (current_password, new_password) => api.call('POST', '/api/me/password', { token, body: { current_password, new_password } });
    assert.match((await change('WrongCurrent1', 'Advising2026x')).body.error, /Current password is wrong/);
    assert.match((await change(ADMIN_PASSWORD, 'short1')).body.error, /at least 8/);
    assert.match((await change(ADMIN_PASSWORD, 'onlyletters')).body.error, /letters and numbers/);
    assert.match((await change(ADMIN_PASSWORD, 'admin123')).body.error, /too common/);
    assert.match((await change(ADMIN_PASSWORD, 'chair2026x')).body.error, /email name/);
    assert.match((await change(ADMIN_PASSWORD, ADMIN_PASSWORD)).body.error, /different password/);
  });
  it('after a good change: new token works, old token is signed out, old password fails', async () => {
    const r = await api.call('POST', '/api/me/password', { token, body: { current_password: ADMIN_PASSWORD, new_password: 'Advising2026x' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.must_change_password, false);
    assert.equal((await api.call('GET', '/api/dashboard', { token: r.body.token })).status, 200);
    const old = await api.call('GET', '/api/me', { token });
    assert.equal(old.status, 401);
    assert.match(old.body.error, /signed out/);
    assert.equal((await api.login(ADMIN_EMAIL, ADMIN_PASSWORD)).status, 401);
    assert.equal((await api.login(ADMIN_EMAIL, 'Advising2026x')).status, 200);
  });
});

describe('lockout after wrong passwords', () => {
  it('locks the account on the 5th wrong password, even for the right password', async () => {
    const email = 'yusuf@university.edu';
    for (let i = 1; i <= 4; i++) {
      const r = await api.login(email, `Wrong${i}abcd`);
      assert.equal(r.status, 401);
      assert.match(r.body.error, /Wrong email or password/);
    }
    const fifth = await api.login(email, 'Wrong5abcd');
    assert.match(fifth.body.error, /locked for 15 minutes/);
    const right = await api.login(email, DEMO_PASSWORD);
    assert.equal(right.status, 429);
    assert.match(right.body.error, /Try again in \d+ minute/);
  });
  it('does not lock other accounts', async () => {
    assert.equal((await api.login('huda@university.edu', DEMO_PASSWORD)).status, 200);
  });
  it('a wrong password count resets after a successful sign-in', async () => {
    const email = 'assistant.ee@university.edu';
    for (let i = 0; i < 4; i++) await api.login(email, 'Wrong1abcd');
    assert.equal((await api.login(email, DEMO_PASSWORD)).status, 200);
    for (let i = 0; i < 4; i++) assert.equal((await api.login(email, 'Wrong1abcd')).status, 401);
    assert.equal((await api.login(email, DEMO_PASSWORD)).status, 200);
  });
  it('limits sign-in attempts per address to 20 a minute', async () => {
    const ip = '10.99.99.99';
    let limited = 0;
    for (let i = 0; i < 22; i++) {
      const r = await api.login(`flood${i}@university.edu`, 'Wrong1abcd', ip);
      if (r.status === 429) limited++;
    }
    assert.equal(limited, 2);
  });
});

describe('admin actions on accounts', () => {
  let admin, faisalId;
  before(async () => {
    admin = await api.tokenFor(ADMIN_EMAIL, 'Advising2026x');
    faisalId = (await api.call('GET', '/api/users?role=faculty', { token: admin })).body.find((u) => u.email === 'faisal@university.edu').id;
  });

  it('password reset: forces a change and signs the person out everywhere', async () => {
    const faisal = await api.tokenFor('faisal@university.edu');
    const r = await api.call('PUT', `/api/users/${faisalId}`, { token: admin, body: { password: 'Temporary2026' } });
    assert.equal(r.status, 200);
    assert.equal((await api.call('GET', '/api/me', { token: faisal })).status, 401);
    const again = await api.login('faisal@university.edu', 'Temporary2026');
    assert.equal(again.body.user.must_change_password, true);
    assert.equal((await api.call('GET', '/api/students', { token: again.body.token })).status, 403);
  });
  it('a reset with a weak password changes nothing else', async () => {
    const before = (await api.call('GET', '/api/users?role=faculty', { token: admin })).body.find((u) => u.id === faisalId);
    const r = await api.call('PUT', `/api/users/${faisalId}`, { token: admin, body: { name: 'Changed Name', password: 'weak' } });
    assert.equal(r.status, 400);
    const after = (await api.call('GET', '/api/users?role=faculty', { token: admin })).body.find((u) => u.id === faisalId);
    assert.equal(after.name, before.name);
  });
  it('deactivation signs the person out and blocks sign-in; reactivation restores it', async () => {
    const huda = await api.tokenFor('huda@university.edu');
    const hudaId = (await api.call('GET', '/api/me', { token: huda })).body.id;
    assert.equal((await api.call('PUT', `/api/users/${hudaId}`, { token: admin, body: { active: false } })).status, 200);
    assert.equal((await api.call('GET', '/api/me', { token: huda })).status, 401);
    const blocked = await api.login('huda@university.edu', DEMO_PASSWORD);
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.error, /deactivated/);
    await api.call('PUT', `/api/users/${hudaId}`, { token: admin, body: { active: true } });
    assert.equal((await api.login('huda@university.edu', DEMO_PASSWORD)).status, 200);
  });
  it('the chairman cannot deactivate their own account', async () => {
    const me = (await api.call('GET', '/api/me', { token: admin })).body;
    const r = await api.call('PUT', `/api/users/${me.id}`, { token: admin, body: { active: false } });
    assert.equal(r.status, 400);
  });
});

describe('response headers', () => {
  it('API responses are not cached and carry security headers', async () => {
    const r = await api.call('GET', '/api/health');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-powered-by'), null);
  });
});
