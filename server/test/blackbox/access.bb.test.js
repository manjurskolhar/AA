// Black-box: who can see and change what, for each role, through the HTTP API only.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

let srv, api, T, U, P, C;
const byNo = (list, no) => list.find((s) => s.student_no === no);

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    chair: await chairmanToken(api),
    sara: await api.tokenFor('assistant.cs@university.edu'), // assistant admin, CS program
    omar: await api.tokenFor('assistant.ee@university.edu'), // assistant admin, EE program
    faisal: await api.tokenFor('faisal@university.edu'),     // advisor of 441000101-103
    huda: await api.tokenFor('huda@university.edu'),         // advisor of 441000104
    yusuf: await api.tokenFor('yusuf@university.edu'),       // engineering, no advisees
  };
  U = Object.fromEntries((await api.call('GET', '/api/users', { token: T.chair })).body.map((u) => [u.email.split('@')[0], u]));
  P = Object.fromEntries((await api.call('GET', '/api/programs', { token: T.chair })).body.map((p) => [p.code, p]));
  C = Object.fromEntries((await api.call('GET', '/api/colleges', { token: T.chair })).body.map((c) => [c.name.includes('Engineering') ? 'eng' : 'ccis', c]));
});
after(() => srv.stop());

describe('role permissions', () => {
  const forbidden = [
    ['POST', '/api/colleges', { name: 'X' }], ['POST', '/api/programs', { name: 'X', code: 'X', college_id: 1 }],
    ['GET', '/api/users'], ['POST', '/api/users', { name: 'X', email: 'x@u.edu', password: 'Abcdefg123', role: 'faculty', college_id: 1 }],
    ['GET', '/api/audit'], ['GET', '/api/reports/colleges'], ['GET', '/api/reports/programs'], ['GET', '/api/reports/advisors?program_id=1'],
  ];
  for (const [method, url, body] of forbidden) {
    it(`faculty cannot ${method} ${url}`, async () => {
      const r = await api.call(method, url, { token: T.faisal, body });
      assert.equal(r.status, 403);
    });
  }
  it('assistant admins cannot manage colleges, programs, the activity log or university reports', async () => {
    assert.equal((await api.call('POST', '/api/colleges', { token: T.sara, body: { name: 'X' } })).status, 403);
    assert.equal((await api.call('DELETE', `/api/programs/${P.CS.id}`, { token: T.sara })).status, 403);
    assert.equal((await api.call('GET', '/api/audit', { token: T.sara })).status, 403);
    assert.equal((await api.call('GET', '/api/reports/colleges', { token: T.sara })).status, 403);
  });
  it('only the chairman and faculty can delete students', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.sara })).body, '441000101');
    assert.equal((await api.call('DELETE', `/api/students/${s.id}`, { token: T.sara })).status, 403);
  });
});

describe('adding faculty and assistant admins', () => {
  it('the administrator adds a faculty member to a program; they must change the password at first sign-in', async () => {
    const r = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'Dr. New', email: 'new.faculty@university.edu', password: 'Welcome2026a', role: 'faculty', program_id: P.EE.id, college_id: C.ccis.id } });
    assert.equal(r.status, 201);
    assert.equal(r.body.college_id, C.eng.id);
    assert.equal(r.body.program_id, P.EE.id);
    const login = await api.login('new.faculty@university.edu', 'Welcome2026a');
    assert.equal(login.body.user.must_change_password, true);
  });
  it('faculty need a program', async () => {
    const r = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'X', email: 'nocollege@university.edu', password: 'Welcome2026a', role: 'faculty', college_id: C.ccis.id } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /program/);
  });
  it('the chairman adds an assistant admin; the college comes from the chosen program', async () => {
    const r = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'Asst IS', email: 'assistant.is@university.edu', password: 'Welcome2026a', role: 'assistant', program_id: P.IS.id, college_id: C.eng.id } });
    assert.equal(r.status, 201);
    assert.equal(r.body.program_id, P.IS.id);
    assert.equal(r.body.college_id, C.ccis.id);
  });
  it('assistant admins need a real program', async () => {
    assert.equal((await api.call('POST', '/api/users', { token: T.chair, body: { name: 'X', email: 'a1@university.edu', password: 'Welcome2026a', role: 'assistant' } })).status, 400);
    assert.equal((await api.call('POST', '/api/users', { token: T.chair, body: { name: 'X', email: 'a2@university.edu', password: 'Welcome2026a', role: 'assistant', program_id: 9999 } })).status, 400);
  });
  it('rejects duplicate emails, unknown roles and weak temporary passwords', async () => {
    const add = (body) => api.call('POST', '/api/users', { token: T.chair, body: { name: 'X', role: 'faculty', program_id: P.CS.id, password: 'Welcome2026a', ...body } });
    assert.equal((await add({ email: 'faisal@university.edu' })).status, 409);
    assert.equal((await add({ email: 'r@university.edu', role: 'superuser' })).status, 400);
    assert.equal((await add({ email: 'w@university.edu', password: '12345678' })).status, 400);
  });
  it('an assistant admin can add faculty only, always in their own program', async () => {
    const r = await api.call('POST', '/api/users', { token: T.sara, body: { name: 'Dr. Via Sara', email: 'via.sara@university.edu', password: 'Welcome2026a', role: 'faculty', college_id: C.eng.id, program_id: P.EE.id } });
    assert.equal(r.status, 201);
    assert.equal(r.body.college_id, C.ccis.id);
    assert.equal(r.body.program_id, P.CS.id);
    const admin = await api.call('POST', '/api/users', { token: T.sara, body: { name: 'X', email: 'evil.admin@university.edu', password: 'Welcome2026a', role: 'admin' } });
    assert.equal(admin.status, 403);
    const asst = await api.call('POST', '/api/users', { token: T.sara, body: { name: 'X', email: 'evil.asst@university.edu', password: 'Welcome2026a', role: 'assistant', program_id: P.CS.id } });
    assert.equal(asst.status, 403);
  });
  it('an assistant admin sees faculty in their college, and edits only those in their program', async () => {
    const list = (await api.call('GET', '/api/users', { token: T.sara })).body;
    assert.ok(list.length > 0);
    assert.ok(list.every((u) => u.role === 'faculty' && u.college_id === C.ccis.id));
    assert.equal((await api.call('PUT', `/api/users/${U.yusuf.id}`, { token: T.sara, body: { name: 'Hacked' } })).status, 403);
    assert.equal((await api.call('PUT', `/api/users/${U.chair.id}`, { token: T.sara, body: { password: 'Hacked2026a' } })).status, 403);
    assert.equal((await api.call('PUT', `/api/users/${U.faisal.id}`, { token: T.sara, body: { phone: '+966500000999' } })).status, 200);
    assert.equal((await api.call('PUT', `/api/users/${U.huda.id}`, { token: T.sara, body: { phone: '+966500000999' } })).status, 403);
  });
  it('a chairman moves faculty between programs of their college only; an assistant cannot move them out', async () => {
    const ccis = await api.tokenFor('chairman.ccis@university.edu');
    const moved = await api.call('PUT', `/api/users/${U.huda.id}`, { token: ccis, body: { program_id: P.CS.id } });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.program_id, P.CS.id);
    assert.equal((await api.call('PUT', `/api/users/${U.huda.id}`, { token: ccis, body: { program_id: P.EE.id } })).status, 403);
    assert.equal((await api.call('PUT', `/api/users/${U.huda.id}`, { token: T.sara, body: { program_id: P.IS.id } })).status, 403);
    assert.equal((await api.call('PUT', `/api/users/${U.huda.id}`, { token: ccis, body: { program_id: P.IS.id } })).status, 200);
    assert.equal((await api.call('PUT', `/api/users/${U['assistant.cs'].id}`, { token: ccis, body: { program_id: P.IS.id } })).status, 400);
    const audit = (await api.call('GET', '/api/audit?action=user_program_changed', { token: T.chair })).body;
    assert.ok(audit.length >= 2);
  });
});

describe('who sees which students', () => {
  it('a faculty advisor sees only their own advisees', async () => {
    const list = (await api.call('GET', '/api/students', { token: T.faisal })).body;
    assert.deepEqual(list.map((s) => s.student_no).sort(), ['441000101', '441000102', '441000103']);
    assert.equal((await api.call('GET', '/api/students', { token: T.yusuf })).body.length, 0);
  });
  it("opening another advisor's student gives 404, not the record", async () => {
    const lina = byNo((await api.call('GET', '/api/students', { token: T.huda })).body, '441000104');
    const r = await api.call('GET', `/api/students/${lina.id}`, { token: T.faisal });
    assert.equal(r.status, 404);
    assert.equal(r.body.name, undefined);
    assert.equal((await api.call('PUT', `/api/students/${lina.id}`, { token: T.faisal, body: { phone: '1' } })).status, 404);
    assert.equal((await api.call('DELETE', `/api/students/${lina.id}`, { token: T.faisal })).status, 404);
  });
  it('an assistant admin sees only students in their program', async () => {
    const cs = (await api.call('GET', '/api/students', { token: T.sara })).body;
    assert.ok(cs.length > 0 && cs.every((s) => s.program_code === 'CS'));
    assert.equal((await api.call('GET', '/api/students', { token: T.omar })).body.length, 0);
    const khalid = byNo((await api.call('GET', '/api/students/lookup?q=441000103', { token: T.yusuf })).body, '441000103'); // IS program
    assert.equal((await api.call('GET', `/api/students/${khalid.id}`, { token: T.sara })).status, 404);
  });
  it('the chairman sees no student records, concerns, appointments or courses, and cannot add students', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.faisal })).body, '441000101');
    for (const [method, path] of [['GET', '/api/students'], ['GET', `/api/students/${s.id}`], ['GET', '/api/students/lookup?q=4410'],
      ['GET', '/api/cases'], ['GET', '/api/appointments'], ['GET', '/api/courses'], ['DELETE', `/api/students/${s.id}`]]) {
      const r = await api.call(method, path, { token: T.chair });
      assert.equal(r.status, 403, `${method} ${path}`);
      assert.equal(r.body.name, undefined);
    }
    const add = await api.call('POST', '/api/students', { token: T.chair, body: { student_no: '441000299', name: 'X', program_id: P.CS.id, faculty_id: U.faisal.id } });
    assert.equal(add.status, 403);
    const up = await api.upload('/api/students/upload', T.chair, 'list.csv', 'Student ID,Name,Program\n441000298,Y,CS\n', { faculty_id: U.faisal.id });
    assert.equal(up.status, 403);
    assert.equal((await api.call('GET', '/api/students/lookup?q=44100029', { token: T.yusuf })).body.length, 0);
    const d = (await api.call('GET', '/api/dashboard', { token: T.chair })).body;
    assert.equal(d.stats.students, 4);
  });
  it('the university-wide lookup gives teachers names and IDs but no contact details', async () => {
    const r = await api.call('GET', '/api/students/lookup?q=4410001', { token: T.yusuf });
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 4);
    for (const s of r.body) {
      assert.equal(s.phone, undefined);
      assert.equal(s.email, undefined);
    }
    assert.deepEqual((await api.call('GET', '/api/students/lookup?q=4', { token: T.yusuf })).body, []);
  });
  it('search text with SQL characters is treated as text', async () => {
    for (const q of ["' OR 1=1 --", '%', '_', '"; DROP TABLE students; --']) {
      const r = await api.call('GET', `/api/students?q=${encodeURIComponent(q)}`, { token: T.huda });
      assert.equal(r.status, 200, q);
      assert.ok(r.body.every((s) => s.faculty_id === U.huda.id), q);
    }
  });
  it('opening a student record is written to the activity log', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.faisal })).body, '441000102');
    await api.call('GET', `/api/students/${s.id}`, { token: T.faisal });
    const log = (await api.call('GET', '/api/audit?action=student_viewed', { token: T.chair })).body;
    assert.ok(log.some((e) => e.user_id === U.faisal.id && e.entity_id === String(s.id)));
    assert.match(log[0].at, /Z$/);
  });
});

describe('changing a student', () => {
  it('a faculty advisor can update contact details but not move a student to another advisor', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.faisal })).body, '441000102');
    const ok = await api.call('PUT', `/api/students/${s.id}`, { token: T.faisal, body: { phone: '+966511119999' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.phone, '+966511119999');
    const move = await api.call('PUT', `/api/students/${s.id}`, { token: T.faisal, body: { faculty_id: U.huda.id } });
    assert.equal(move.status, 403);
  });
  it('an assistant admin can reassign within the college, but not to another college', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.sara })).body, '441000102');
    assert.equal((await api.call('PUT', `/api/students/${s.id}`, { token: T.sara, body: { faculty_id: U.yusuf.id } })).status, 403);
    const r = await api.call('PUT', `/api/students/${s.id}`, { token: T.sara, body: { faculty_id: U.huda.id } });
    assert.equal(r.status, 200);
    assert.equal(r.body.faculty_id, U.huda.id);
    assert.ok((await api.call('GET', '/api/students', { token: T.huda })).body.some((x) => x.id === s.id));
    assert.ok(!(await api.call('GET', '/api/students', { token: T.faisal })).body.some((x) => x.id === s.id));
  });
  it('the chairman cannot change or reassign a student', async () => {
    const s = byNo((await api.call('GET', '/api/students', { token: T.faisal })).body, '441000101');
    assert.equal((await api.call('PUT', `/api/students/${s.id}`, { token: T.chair, body: { faculty_id: U.huda.id } })).status, 403);
    assert.equal((await api.call('GET', `/api/students/${s.id}`, { token: T.faisal })).body.faculty_id, U.faisal.id);
  });
  it('adding a student checks program, college and duplicates', async () => {
    const add = (token, body) => api.call('POST', '/api/students', { token, body });
    assert.equal((await add(T.faisal, { student_no: '441000201', name: 'New One', program_id: P.CS.id })).status, 201);
    assert.equal((await add(T.faisal, { student_no: '441000201', name: 'Again', program_id: P.CS.id })).status, 409);
    assert.equal((await add(T.faisal, { student_no: '441000202', name: 'Wrong College', program_id: P.EE.id })).status, 400);
    assert.equal((await add(T.faisal, { student_no: '441000203', program_id: P.CS.id })).status, 400);
    assert.equal((await add(T.sara, { student_no: '441000204', name: 'Not CS', program_id: P.IS.id, faculty_id: U.faisal.id })).status, 403);
    assert.equal((await add(T.omar, { student_no: '441000205', name: 'No Advisor', program_id: P.CS.id })).status, 400);
  });
});

describe('advisee list upload', () => {
  const sheet = [
    'Student ID,Name,Program,Email,Phone',
    '441000301,Upload One,CS,u1@s.edu,+966500000301',
    '441000302,Upload Two,Information Systems,u2@s.edu,',
    '441000303,,CS,,',
    '441000301,Duplicate,CS,,',
    '441000304,Wrong Program,EE,,',
    '441000104,Belongs To Huda,CS,,',
  ].join('\n');

  it('check-only mode reports what would happen and saves nothing', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'list.csv', sheet, { dry_run: 'true' });
    assert.equal(r.status, 200);
    assert.equal(r.body.dry_run, true);
    assert.equal(r.body.created, 2);
    assert.equal(r.body.skipped, 4);
    assert.equal((await api.call('GET', '/api/students/lookup?q=Upload', { token: T.faisal })).body.length, 0);
  });
  it('real upload adds valid rows and explains each skipped row', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'list.csv', sheet);
    assert.equal(r.body.created, 2);
    const msgs = Object.fromEntries(r.body.errors.map((e) => [e.row, e.message]));
    assert.match(msgs[4], /Name is empty/);
    assert.match(msgs[5], /Duplicate/);
    assert.match(msgs[6], /does not match a program/);
    assert.match(msgs[7], /another faculty/);
    const mine = (await api.call('GET', '/api/students', { token: T.faisal })).body.map((s) => s.student_no);
    assert.ok(mine.includes('441000301') && mine.includes('441000302'));
    const lina = byNo((await api.call('GET', '/api/students', { token: T.huda })).body, '441000104');
    assert.equal(lina.name, 'Lina Mahmoud');
  });
  it('uploading the same list again updates instead of duplicating', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'list.csv', 'Student ID,Name,Program\n441000301,Upload One Renamed,CS\n');
    assert.equal(r.body.created, 0);
    assert.equal(r.body.updated, 1);
  });
  it('rejects other file types, unreadable files and missing files', async () => {
    assert.match((await api.upload('/api/students/upload', T.faisal, 'list.docx', 'x')).body.error, /Upload an Excel file/);
    assert.match((await api.upload('/api/students/upload', T.faisal, 'list.pdf', '%PDF-1.4 broken')).body.error, /Could not read/);
    assert.match((await api.upload('/api/students/upload', T.faisal, 'list.xlsx', 'not really excel')).body.error, /Could not read/);
    assert.match((await api.upload('/api/students/upload', T.faisal, 'list.csv', 'Foo,Bar\n1,2\n')).body.error, /header row/);
    const none = await api.call('POST', '/api/students/upload', { token: T.faisal, form: new FormData() });
    assert.equal(none.status, 400);
  });
  it('rejects files over 5 MB', async () => {
    const big = 'Student ID,Name\n' + '441999999,Big\n'.repeat(400_000);
    const r = await api.upload('/api/students/upload', T.faisal, 'big.csv', big);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /5 MB/);
  });
});
