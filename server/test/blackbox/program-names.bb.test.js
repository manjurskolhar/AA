// Black-box: programs have other names, as the university's lists spell them, so a Major such as
// "Health Informatics" or "Bachelor of Nursing" finds HIMT or BSN.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

let srv, api, admin, chair, P = {};
const PW = 'Welcome2026a';

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  admin = await chairmanToken(api);
  const college = (await api.call('POST', '/api/colleges', { token: admin, body: { name: 'College of Applied Medical Sciences' } })).body;
  for (const [code, name, aliases] of [
    ['BSN', 'BSN', 'Nursing, Bachelor of Nursing'],
    ['HIMT', 'HIMT', 'Health Informatics; Health Information Management and Technology'],
    ['PH', 'PH', 'Public Health'],
    ['CN', 'CN', 'Clinical Nutrition'],
  ]) {
    const r = await api.call('POST', '/api/programs', { token: admin, body: { college_id: college.id, code, name, aliases } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    P[code] = r.body;
  }
  await api.call('POST', '/api/users', { token: admin, body: { name: 'Dr. AMS Chair', email: 'chair.ams@university.edu', password: PW, role: 'chairman', college_id: college.id } });
  await api.call('POST', '/api/users', { token: admin, body: { name: 'Dr. HI Advisor', email: 'hi.advisor@university.edu', password: PW, role: 'faculty', program_id: P.HIMT.id } });
  chair = await signIn('chair.ams@university.edu');
});
after(() => srv.stop());

async function signIn(email) {
  let token = await api.tokenFor(email, PW);
  await api.call('POST', '/api/me/password', { token, body: { current_password: PW, new_password: 'Changed2026b' } });
  token = await api.tokenFor(email, 'Changed2026b');
  return token;
}

const list = (rows) => `<table><tr><th>ID</th><th>Name</th><th>Major</th><th>Department</th></tr>
${rows.map(([id, major, dept = major]) => `<tr><td>${id}</td><td>Test ${id}</td><td>${major}</td><td>${dept}</td></tr>`).join('')}</table>`;

describe('program other names', () => {
  it('stores them trimmed and without repeats', () => {
    assert.equal(P.HIMT.aliases, 'Health Informatics, Health Information Management and Technology');
  });
  it('matches majors by code, name, other name, or a longer title containing one', async () => {
    const fac = await signIn('hi.advisor@university.edu');
    const r = await api.upload('/api/students/upload', fac, 'list.html', list([
      ['228000001', 'Health Informatics'], ['228000002', 'Public Health'], ['228000003', 'Clinical Nutrition'],
      ['228000004', 'Bachelor of Nursing'], ['228000005', 'Nursing'], ['228000006', 'Bachelor of Science in Nursing'],
      ['228000007', 'HIMT'], ['228000008', '', ''], ['228000009', 'Dentistry'],
    ]), { dry_run: 'false' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.created, 8, JSON.stringify(r.body.errors));
    assert.deepEqual(r.body.errors.map((e) => e.student_no), ['228000009']);
    const byNo = Object.fromEntries((await api.call('GET', '/api/students', { token: fac })).body.map((s) => [s.student_no, s.program_code]));
    assert.deepEqual(byNo, {
      228000001: 'HIMT', 228000002: 'PH', 228000003: 'CN', 228000004: 'BSN', 228000005: 'BSN', 228000006: 'BSN', 228000007: 'HIMT',
      228000008: 'HIMT', // no major: the advisor's own program
    });
  });
  it('the chairman edits other names; a name already used by another program is refused', async () => {
    const ok = await api.call('PUT', `/api/programs/${P.PH.id}`, { token: chair, body: { aliases: 'Public Health, Community Health' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.aliases, 'Public Health, Community Health');
    const clash = await api.call('PUT', `/api/programs/${P.CN.id}`, { token: chair, body: { aliases: 'Clinical Nutrition, Nursing' } });
    assert.equal(clash.status, 409);
    assert.match(clash.body.error, /Nursing.*BSN/);
    const renamed = await api.call('PUT', `/api/programs/${P.BSN.id}`, { token: chair, body: { name: 'Bachelor of Science in Nursing' } });
    assert.equal(renamed.body.name, 'Bachelor of Science in Nursing');
    assert.equal(renamed.body.aliases, 'Nursing, Bachelor of Nursing');
  });
  it("another college's chairman cannot edit them", async () => {
    const ccis = await api.tokenFor('chairman.ccis@university.edu');
    assert.equal((await api.call('PUT', `/api/programs/${P.PH.id}`, { token: ccis, body: { aliases: 'X' } })).status, 404);
    const fac = await api.tokenFor('faisal@university.edu');
    assert.equal((await api.call('PUT', `/api/programs/${P.PH.id}`, { token: fac, body: { aliases: 'X' } })).status, 403);
  });
});
