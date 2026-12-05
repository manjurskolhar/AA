// Black-box: "Forgot password?" sends a request to whoever may reset that person's password, and the server
// command resets an account nobody in the app can, such as the only Academic Advising Unit account.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer, client, chairmanToken, nextIp, ADMIN_EMAIL, DEMO_PASSWORD } from '../helpers/server.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
let srv, api, T, U;
const forgot = (email, ip = nextIp()) => api.call('POST', '/api/public/forgot-password', { body: { email }, ip });
const requests = async (token) => (await api.call('GET', '/api/password-requests', { token })).body.map((u) => u.email);

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    admin: await chairmanToken(api),
    ccis: await api.tokenFor('chairman.ccis@university.edu'),
    eng: await api.tokenFor('chairman.eng@university.edu'),
    sara: await api.tokenFor('assistant.cs@university.edu'),
    faisal: await api.tokenFor('faisal@university.edu'),
  };
  U = Object.fromEntries((await api.call('GET', '/api/users', { token: T.admin })).body.map((u) => [u.email, u]));
});
after(() => srv.stop());

describe('forgot password', () => {
  it('answers the same for a real and an unknown email', async () => {
    const real = await forgot('faisal@university.edu');
    const unknown = await forgot('nobody@university.edu');
    assert.equal(real.status, 200);
    assert.deepEqual(real.body, unknown.body);
  });
  it("shows a faculty member's request to their chairman, their program's assistant chairman and the Advising Unit only", async () => {
    assert.ok((await requests(T.ccis)).includes('faisal@university.edu'));
    assert.ok((await requests(T.sara)).includes('faisal@university.edu'), 'Faisal is in CS, Sara is the CS assistant');
    assert.ok((await requests(T.admin)).includes('faisal@university.edu'));
    assert.ok(!(await requests(T.eng)).includes('faisal@university.edu'));
    assert.equal((await api.call('GET', '/api/password-requests', { token: T.faisal })).status, 403);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.ccis })).body.stats.password_requests, 1);
  });
  it("an assistant chairman does not get requests from another program's faculty", async () => {
    await forgot('huda@university.edu');
    assert.ok(!(await requests(T.sara)).includes('huda@university.edu'), 'Huda is in IS');
    assert.ok((await requests(T.ccis)).includes('huda@university.edu'));
  });
  it("a chairman's request goes to the Advising Unit, not to other chairmen", async () => {
    await forgot('chairman.eng@university.edu');
    assert.ok((await requests(T.admin)).includes('chairman.eng@university.edu'));
    assert.ok(!(await requests(T.ccis)).includes('chairman.eng@university.edu'));
  });
  it('resetting the password clears the request; the person must choose a new password', async () => {
    const r = await api.call('PUT', `/api/users/${U['faisal@university.edu'].id}`, { token: T.sara, body: { password: 'Temporary2026x' } });
    assert.equal(r.status, 200);
    assert.ok(!(await requests(T.ccis)).includes('faisal@university.edu'));
    const login = await api.login('faisal@university.edu', 'Temporary2026x');
    assert.equal(login.body.user.must_change_password, true);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.faisal })).status, 401, 'old sign-ins end');
  });
  it('a request can be dismissed, and remembering the password clears it too', async () => {
    const huda = U['huda@university.edu'];
    assert.equal((await api.call('POST', `/api/password-requests/${huda.id}/dismiss`, { token: T.eng })).status, 404);
    assert.equal((await api.call('POST', `/api/password-requests/${huda.id}/dismiss`, { token: T.ccis })).status, 200);
    assert.ok(!(await requests(T.ccis)).includes('huda@university.edu'));
    await forgot('yusuf@university.edu');
    assert.ok((await requests(T.eng)).includes('yusuf@university.edu'));
    await api.tokenFor('yusuf@university.edu');
    assert.ok(!(await requests(T.eng)).includes('yusuf@university.edu'));
  });
  it('limits requests from one device', async () => {
    const ip = nextIp();
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await forgot(`x${i}@university.edu`, ip)).status);
    assert.deepEqual(codes.slice(5), [429, 429]);
  });
  it('a reset ends a lockout after wrong passwords', async () => {
    const omar = 'assistant.ee@university.edu';
    for (let i = 0; i < 5; i++) await api.login(omar, 'Wrong2026x');
    assert.equal((await api.login(omar, DEMO_PASSWORD)).status, 429);
    await api.call('PUT', `/api/users/${U[omar].id}`, { token: T.admin, body: { password: 'Temporary2026y' } });
    assert.equal((await api.login(omar, 'Temporary2026y')).status, 200);
  });
});

describe('server command: reset-password', () => {
  const run = (...args) => spawnSync(process.execPath, ['--no-warnings', path.join(SRC, 'reset-password.js'), ...args],
    { env: { ...process.env, DATA_DIR: srv.dataDir }, encoding: 'utf8' });
  it('gives the Advising Unit account a temporary password that must be changed', async () => {
    const r = run(ADMIN_EMAIL);
    assert.equal(r.status, 0, r.stderr);
    const temp = /^\s{4}(\S+)$/m.exec(r.stdout)[1];
    assert.equal(temp.length, 12);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.admin })).status, 401, 'old sign-ins end');
    const login = await api.login(ADMIN_EMAIL, temp);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.must_change_password, true);
    const token = login.body.token;
    assert.equal((await api.call('POST', '/api/me/password', { token, body: { current_password: temp, new_password: 'NewAdmin2026z' } })).status, 200);
    const fresh = await api.tokenFor(ADMIN_EMAIL, 'NewAdmin2026z');
    const log = (await api.call('GET', '/api/audit?action=password_reset', { token: fresh })).body;
    assert.ok(log.some((e) => e.user_name === 'Server command' && e.detail.includes(ADMIN_EMAIL)));
  });
  it('refuses unknown emails and a missing argument', () => {
    assert.equal(run('nobody@university.edu').status, 1);
    assert.equal(run().status, 1);
  });
});
