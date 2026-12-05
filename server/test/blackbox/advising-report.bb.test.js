// Black-box: the university's "Academic Advising" report, with the Academic Advisor Info block above the
// Students Information table. Names and numbers here are made up.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client } from '../helpers/server.js';

let srv, api, T;

const report = ({ email = 'faisal@university.edu', department = 'Software Track', rows }) => `<html><body>
<h1>Academic Advising</h1>
<h2>Academic Advisor Info</h2>
<table border="1">
<tr><td align="right">ID</td><td>209999</td></tr>
<tr><td>Name</td><td></td></tr>
<tr><td>College</td><td>Computer and Information Sciences</td></tr>
<tr><td>Department</td><td>${department}</td></tr>
<tr><td>E-Mail</td><td>${email}</td></tr>
<tr><td>Current Term</td><td>1448 الفصل الأول</td></tr>
<tr><td>Next Term</td><td>1448 الفصل الثاني</td></tr>
</table>
<h2>Students Information</h2>
<table border="1">
<tr><th>Sequence</th><th>ID</th><th>Name</th><th>Campus</th><th>Level</th><th>Major</th><th>College</th><th>Department</th><th>Earned<br>Hours</th><th>Mobile</th><th>GPA</th><th>Status</th></tr>
${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${r.id}</td><td>${r.name}</td><td>MALE - TEST</td><td>Bachelor</td><td>${r.major ?? ''}</td><td>Computer and Information Sciences</td><td>${r.dept ?? ''}</td><td>${r.hours ?? ''}</td><td>05000000${String(i).padStart(2, '0')}</td><td>${r.gpa ?? ''}</td><td><img src="warn.gif" alt="${r.status ?? 'Warning'}"></td></tr>`).join('\n')}
</table></body></html>`;

const ROWS = [
  { id: '229000001', name: 'Test Student One', major: 'Software Track', dept: 'Software Track', hours: 96, gpa: '3.9' },
  { id: '229000002', name: 'Test Student Two', major: 'Software Track', dept: 'Software Track', hours: 24, gpa: '2.5', status: 'Academic Warning' },
  { id: '229000003', name: 'Test Student Three (new, no major yet)' },
  { id: '229000004', name: 'Test Student Four (new, no major yet)' },
];

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    faisal: await api.tokenFor('faisal@university.edu'),
    huda: await api.tokenFor('huda@university.edu'),
    sara: await api.tokenFor('assistant.cs@university.edu'),
  };
});
after(() => srv.stop());

describe('academic advising report', () => {
  it("reads the advisor block, and puts students in the advisor's program when the department name differs or is blank", async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'advising.xls', report({ rows: ROWS }), { dry_run: 'true' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.skipped, 0, JSON.stringify(r.body.errors));
    assert.equal(r.body.created, 4);
    assert.equal(r.body.sheet_advisor.email, 'faisal@university.edu');
    assert.equal(r.body.sheet_advisor.department, 'Software Track');
    assert.equal(r.body.sheet_advisor.program, 'CS');
    assert.deepEqual(r.body.warnings, []);
    const done = await api.upload('/api/students/upload', T.faisal, 'advising.xls', report({ rows: ROWS }));
    assert.equal(done.body.created, 4);
    const mine = (await api.call('GET', '/api/students', { token: T.faisal })).body.filter((s) => s.student_no.startsWith('229'));
    assert.equal(mine.length, 4);
    assert.ok(mine.every((s) => s.program_code === 'CS'));
    const two = mine.find((s) => s.student_no === '229000002');
    assert.equal(two.academic_status, 'Academic Warning');
    assert.equal(two.gpa, '2.5');
    assert.equal(two.earned_hours, '24');
  });
  it("refuses a faculty member importing another advisor's list", async () => {
    const r = await api.upload('/api/students/upload', T.huda, 'advising.xls', report({ rows: ROWS }), { dry_run: 'true' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /belongs to the advisor faisal@university\.edu/);
  });
  it('an assistant chairman who chooses no advisor gets the one named in the file', async () => {
    const rows = [{ id: '229000011', name: 'Test Student Eleven' }];
    const r = await api.upload('/api/students/upload', T.sara, 'advising.xls', report({ rows }), { dry_run: 'true' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.advisor.email, 'faisal@university.edu');
    assert.equal(r.body.created, 1);
  });
  it('tells the assistant chairman when the advisor in the file has no account', async () => {
    const r = await api.upload('/api/students/upload', T.sara, 'advising.xls', report({ email: 'nobody@university.edu', rows: ROWS }), { dry_run: 'true' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /nobody@university\.edu, who has no active faculty account/);
  });
  it('warns when the chosen advisor is not the one named in the file', async () => {
    const huda = (await api.call('GET', '/api/users?role=faculty', { token: T.sara })).body.find((u) => u.email === 'huda@university.edu');
    const rows = [{ id: '229000021', name: 'Test Student 21' }];
    const r = await api.upload('/api/students/upload', T.sara, 'advising.xls', report({ rows }), { dry_run: 'true', faculty_id: huda.id });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.warnings.length, 1);
    assert.match(r.body.warnings[0], /names faisal@university\.edu/);
  });
  it('a department that is neither a program nor the advisor block department is still reported', async () => {
    const rows = [{ id: '229000031', name: 'Test Student 31', major: 'Dentistry', dept: 'Dentistry' }];
    const r = await api.upload('/api/students/upload', T.faisal, 'advising.xls', report({ rows }), { dry_run: 'true' });
    assert.equal(r.body.skipped, 1);
    assert.match(r.body.errors[0].message, /Dentistry/);
  });
});
