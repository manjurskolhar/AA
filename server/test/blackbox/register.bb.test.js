// Black-box: faculty register themselves for a program and can sign in only after their college chairman or the
// program's assistant chairman approves them.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken, nextIp } from '../helpers/server.js';

let srv, api, T, P;
const PW = 'Register2026a';
const register = (body, ip = nextIp()) => api.call('POST', '/api/public/register', { body, ip });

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
  P = Object.fromEntries((await api.call('GET', '/api/public/programs')).body.map((p) => [p.code, p]));
});
after(() => srv.stop());

describe('faculty self-registration', () => {
  it('lists programs for the form without signing in, names only', async () => {
    const r = await api.call('GET', '/api/public/programs');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body[0]).sort(), ['code', 'college_id', 'college_name', 'id', 'name']);
  });
  it('registers, cannot sign in until approved, and is not offered as an advisor meanwhile', async () => {
    const r = await register({ name: 'Dr. New CS', email: 'New.CS@university.edu', password: PW, program_id: P.CS.id, phone: '+966500001111' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const login = await api.login('new.cs@university.edu', PW);
    assert.equal(login.status, 403);
    assert.match(login.body.error, /waiting for approval/);
    const users = (await api.call('GET', '/api/users?role=faculty', { token: T.ccis })).body;
    assert.ok(!users.some((u) => u.email === 'new.cs@university.edu'));
  });
  it('shows the request to the chairman of that college and the assistant chairman of that program only', async () => {
    const mine = (await api.call('GET', '/api/registrations', { token: T.ccis })).body;
    const reg = mine.find((u) => u.email === 'new.cs@university.edu');
    assert.ok(reg);
    assert.equal(reg.program_name, 'Computer Science');
    assert.ok((await api.call('GET', '/api/registrations', { token: T.sara })).body.some((u) => u.id === reg.id));
    assert.ok(!(await api.call('GET', '/api/registrations', { token: T.eng })).body.some((u) => u.id === reg.id));
    assert.equal((await api.call('GET', '/api/registrations', { token: T.faisal })).status, 403);
    assert.equal((await api.call('POST', `/api/registrations/${reg.id}/approve`, { token: T.eng })).status, 404);
    assert.equal((await api.call('PUT', `/api/users/${reg.id}`, { token: T.ccis, body: { active: true } })).status, 404);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.ccis })).body.stats.registrations_pending, mine.length);
  });
  it('signs in after approval, as faculty of that program', async () => {
    const reg = (await api.call('GET', '/api/registrations', { token: T.sara })).body.find((u) => u.email === 'new.cs@university.edu');
    assert.equal((await api.call('POST', `/api/registrations/${reg.id}/approve`, { token: T.sara })).status, 200);
    assert.equal((await api.call('POST', `/api/registrations/${reg.id}/approve`, { token: T.sara })).status, 404);
    const login = await api.login('new.cs@university.edu', PW);
    assert.equal(login.status, 200, JSON.stringify(login.body));
    assert.equal(login.body.user.role, 'faculty');
    assert.equal(login.body.user.program_id, P.CS.id);
    assert.equal(login.body.user.must_change_password, false);
  });
  it('a declined request is removed and the email can register again', async () => {
    assert.equal((await register({ name: 'Wrong Person', email: 'wrong@university.edu', password: PW, program_id: P.EE.id })).status, 201);
    const reg = (await api.call('GET', '/api/registrations', { token: T.eng })).body.find((u) => u.email === 'wrong@university.edu');
    assert.equal((await api.call('POST', `/api/registrations/${reg.id}/decline`, { token: T.ccis })).status, 404);
    assert.equal((await api.call('POST', `/api/registrations/${reg.id}/decline`, { token: T.eng })).status, 200);
    assert.equal((await api.login('wrong@university.edu', PW)).status, 401);
    assert.equal((await register({ name: 'Wrong Person', email: 'wrong@university.edu', password: PW, program_id: P.EE.id })).status, 201);
  });
  it('can only ever create a waiting faculty account, whatever is sent', async () => {
    const r = await register({ name: 'Sneaky Admin', email: 'sneaky@university.edu', password: PW, program_id: P.CS.id, role: 'admin', active: 1, pending: 0 });
    assert.equal(r.status, 201);
    assert.equal((await api.login('sneaky@university.edu', PW)).status, 403);
    const reg = (await api.call('GET', '/api/registrations', { token: T.admin })).body.find((u) => u.email === 'sneaky@university.edu');
    assert.equal(reg.role, 'faculty');
    assert.equal(reg.active, 0);
  });
  it('refuses bad input, taken emails, weak passwords and floods', async () => {
    for (const body of [
      { name: 'X Y Z', email: 'not-an-email', password: PW, program_id: P.CS.id },
      { name: 'X Y Z', email: 'a@university.edu', password: '123', program_id: P.CS.id },
      { name: 'X Y Z', email: 'b@university.edu', password: PW, program_id: 99999 },
      { name: 'X Y Z', email: 'c@university.edu', password: PW },
    ]) assert.equal((await register(body)).status, 400, JSON.stringify(body));
    assert.equal((await register({ name: 'Dup', email: 'FAISAL@university.edu', password: PW, program_id: P.CS.id })).status, 409);
    const ip = nextIp();
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await register({ name: 'Flood', email: `f${i}@university.edu`, password: PW, program_id: P.CS.id }, ip)).status);
    assert.deepEqual(codes.slice(5), [429, 429]);
  });
});

describe('faculty self-registration limited to university email', () => {
  it('refuses other domains when REGISTER_EMAIL_DOMAINS is set', async () => {
    const s = await startServer({ env: { REGISTER_EMAIL_DOMAINS: 'university.edu' } });
    try {
      const c = client(s.base);
      const p = (await c.call('GET', '/api/public/programs')).body[0];
      assert.equal((await c.call('POST', '/api/public/register', { body: { name: 'Gmail User', email: 'x@gmail.com', password: PW, program_id: p.id } })).status, 400);
      assert.equal((await c.call('POST', '/api/public/register', { body: { name: 'Uni User', email: 'x@university.edu', password: PW, program_id: p.id } })).status, 201);
    } finally { await s.stop(); }
  });
});
