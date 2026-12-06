// Black-box: a chairman for each college. Each sees advising progress for their own college only, manages its
// programs, assistant chairmen and faculty, and never sees student records.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

let srv, api, T, U, P, C;

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    admin: await chairmanToken(api),
    ccis: await api.tokenFor('chairman.ccis@university.edu'),
    eng: await api.tokenFor('chairman.eng@university.edu'),
    faisal: await api.tokenFor('faisal@university.edu'),
  };
  U = Object.fromEntries((await api.call('GET', '/api/users', { token: T.admin })).body.map((u) => [u.email.split('@')[0], u]));
  P = Object.fromEntries((await api.call('GET', '/api/programs', { token: T.admin })).body.map((p) => [p.code, p]));
  C = Object.fromEntries((await api.call('GET', '/api/colleges', { token: T.admin })).body.map((c) => [c.name.includes('Engineering') ? 'eng' : 'ccis', c]));
});
after(() => srv.stop());

const sum = (rows, f) => rows.reduce((n, r) => n + r[f], 0);

describe('college chairman: no student records', () => {
  it('is refused students, concerns, appointments and courses, and cannot add students', async () => {
    const s = (await api.call('GET', '/api/students', { token: T.faisal })).body[0];
    for (const [method, path] of [['GET', '/api/students'], ['GET', `/api/students/${s.id}`], ['GET', '/api/students/lookup?q=4410'],
      ['GET', '/api/cases'], ['GET', '/api/appointments'], ['GET', '/api/courses']]) {
      assert.equal((await api.call(method, path, { token: T.ccis })).status, 403, `${method} ${path}`);
    }
    const add = await api.call('POST', '/api/students', { token: T.ccis, body: { student_no: '441000777', name: 'X', program_id: P.CS.id, faculty_id: U.faisal.id } });
    assert.equal(add.status, 403);
    assert.equal((await api.call('GET', '/api/audit', { token: T.ccis })).status, 403);
  });
});

describe('college chairman: progress for their own college only', () => {
  it('sees only their college, its programs, and each faculty advisor in them', async () => {
    const colleges = (await api.call('GET', '/api/reports/colleges', { token: T.ccis })).body;
    assert.deepEqual(colleges.map((c) => c.id), [C.ccis.id]);
    const programs = (await api.call('GET', '/api/reports/programs?college_id=' + C.eng.id, { token: T.ccis })).body;
    assert.deepEqual(programs.map((p) => p.code).sort(), ['CS', 'IS']);
    const advisors = (await api.call('GET', '/api/reports/advisors?college_id=' + C.eng.id, { token: T.ccis })).body;
    assert.ok(advisors.length > 0 && advisors.every((a) => ['CS', 'IS'].includes(a.program_code)));
    assert.equal(sum(advisors, 'total'), colleges[0].total);
    for (const a of advisors) assert.equal(a.student_name, undefined);
  });
  it("asking for another college's program falls back to their own college", async () => {
    const rows = (await api.call('GET', `/api/reports/advisors?program_id=${P.EE.id}`, { token: T.ccis })).body;
    assert.ok(rows.every((a) => a.program_code !== 'EE'));
    const cs = (await api.call('GET', `/api/reports/advisors?program_id=${P.CS.id}`, { token: T.ccis })).body;
    assert.ok(cs.length > 0 && cs.every((a) => a.program_code === 'CS'));
  });
  it('home numbers count their own college only', async () => {
    const mine = (await api.call('GET', '/api/dashboard', { token: T.ccis })).body.stats;
    const [ccis] = (await api.call('GET', '/api/reports/colleges', { token: T.ccis })).body;
    assert.equal(mine.open_cases + mine.scheduled_cases + mine.resolved_cases, ccis.total);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.eng })).body.stats.students, 0);
  });
});

describe('college chairman: programs', () => {
  it('adds a program to their own college, whatever college is sent', async () => {
    const r = await api.call('POST', '/api/programs', { token: T.ccis, body: { name: 'Data Science', code: 'ds', college_id: C.eng.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.college_id, C.ccis.id);
    assert.equal((await api.call('DELETE', `/api/programs/${r.body.id}`, { token: T.ccis })).status, 200);
  });
  it("cannot delete another college's program, or add colleges", async () => {
    assert.equal((await api.call('DELETE', `/api/programs/${P.EE.id}`, { token: T.ccis })).status, 404);
    assert.equal((await api.call('POST', '/api/colleges', { token: T.ccis, body: { name: 'College of X' } })).status, 403);
  });
});

describe('college chairman: accounts', () => {
  it('lists only the assistant chairmen and faculty of their college', async () => {
    const list = (await api.call('GET', '/api/users', { token: T.ccis })).body;
    assert.ok(list.length > 0);
    assert.ok(list.every((u) => ['assistant', 'faculty'].includes(u.role) && u.college_id === C.ccis.id), JSON.stringify(list));
  });
  it('adds an assistant chairman for a program in their college, not in another', async () => {
    const ok = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'Dr. IS Asst', email: 'assistant.is@university.edu', password: 'Welcome2026a', role: 'assistant', program_id: P.IS.id } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.college_id, C.ccis.id);
    const other = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'X', email: 'x.ee@university.edu', password: 'Welcome2026a', role: 'assistant', program_id: P.EE.id } });
    assert.equal(other.status, 403);
  });
  it('adds faculty to a program of their own college only', async () => {
    const r = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'Dr. New', email: 'new.ccis@university.edu', password: 'Welcome2026a', role: 'faculty', program_id: P.IS.id, college_id: C.eng.id } });
    assert.equal(r.status, 201);
    assert.equal(r.body.college_id, C.ccis.id);
    assert.equal(r.body.program_id, P.IS.id);
    const other = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'Dr. X', email: 'x.ee.fac@university.edu', password: 'Welcome2026a', role: 'faculty', program_id: P.EE.id } });
    assert.equal(other.status, 403);
    const none = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'Dr. Y', email: 'y.fac@university.edu', password: 'Welcome2026a', role: 'faculty' } });
    assert.equal(none.status, 400);
  });
  it('cannot create chairmen or administrators', async () => {
    for (const role of ['chairman', 'admin']) {
      const r = await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'X', email: `x.${role}@university.edu`, password: 'Welcome2026a', role, college_id: C.ccis.id } });
      assert.equal(r.status, 403, role);
    }
  });
  it("edits faculty in their college but not another college's", async () => {
    assert.equal((await api.call('PUT', `/api/users/${U.huda.id}`, { token: T.ccis, body: { phone: '+966500009999' } })).status, 200);
    assert.equal((await api.call('PUT', `/api/users/${U.yusuf.id}`, { token: T.ccis, body: { phone: '1' } })).status, 403);
    assert.equal((await api.call('PUT', `/api/users/${U['chairman.eng'].id}`, { token: T.ccis, body: { active: false } })).status, 403);
  });
});

describe('the Advising Unit administrator and chairmen', () => {
  it('the administrator adds a chairman for a college; a college is required', async () => {
    const r = await api.call('POST', '/api/colleges', { token: T.admin, body: { name: 'College of Medicine' } });
    const ok = await api.call('POST', '/api/users', { token: T.admin, body: { name: 'Dr. Med Chair', email: 'chairman.med@university.edu', password: 'Welcome2026a', role: 'chairman', college_id: r.body.id } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.college_id, r.body.id);
    assert.equal(ok.body.program_id, null);
    const none = await api.call('POST', '/api/users', { token: T.admin, body: { name: 'X', email: 'nocol.chair@university.edu', password: 'Welcome2026a', role: 'chairman' } });
    assert.equal(none.status, 400);
    const chairs = (await api.call('GET', '/api/users?role=chairman', { token: T.admin })).body;
    assert.ok(chairs.some((u) => u.email === 'chairman.med@university.edu' && u.college_name === 'College of Medicine'));
  });
  it('the administrator sees progress for every college', async () => {
    const all = (await api.call('GET', '/api/reports/colleges', { token: T.admin })).body;
    assert.ok(all.length >= 3);
  });
});

describe('program report', () => {
  it("gives a chairman their college's programs, with totals that add up and no student identity", async () => {
    const programs = (await api.call('GET', '/api/reports/programs', { token: T.ccis })).body;
    for (const p of programs) {
      const r = await api.call('GET', `/api/reports/program/${p.id}`, { token: T.ccis });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const { summary: s } = r.body;
      assert.equal(s.total, p.total);
      assert.equal(s.completed, p.resolved);
      assert.equal(s.left, p.open + p.scheduled);
      assert.equal(s.students, p.students);
      assert.equal(sum(r.body.by_advisor, 'total'), s.total);
      assert.equal(sum(r.body.by_advisor, 'advisees'), s.students);
      assert.equal(sum(r.body.by_reason, 'total'), s.total);
      assert.equal(sum(r.body.by_academic_status, 'students'), s.students);
      assert.equal(sum(r.body.by_gpa, 'students'), s.students);
      assert.equal(sum(r.body.by_level, 'total'), s.total);
      const students = (await api.call('GET', '/api/students', { token: T.faisal })).body;
      const text = JSON.stringify(r.body);
      for (const st of students) assert.ok(!text.includes(st.student_no) && !text.includes(st.name), 'student identity leaked');
    }
  });
  it("refuses another college's program, and an assistant chairman another program", async () => {
    assert.equal((await api.call('GET', `/api/reports/program/${P.EE.id}`, { token: T.ccis })).status, 404);
    const sara = await api.tokenFor('assistant.cs@university.edu');
    assert.equal((await api.call('GET', `/api/reports/program/${P.CS.id}`, { token: sara })).status, 200);
    assert.equal((await api.call('GET', `/api/reports/program/${P.IS.id}`, { token: sara })).status, 404);
    assert.equal((await api.call('GET', `/api/reports/program/${P.CS.id}`, { token: T.faisal })).status, 403);
  });
  it('limits concerns to the chosen period', async () => {
    const all = (await api.call('GET', `/api/reports/program/${P.CS.id}`, { token: T.ccis })).body;
    const recent = (await api.call('GET', `/api/reports/program/${P.CS.id}?days=30`, { token: T.ccis })).body;
    assert.equal(recent.period_days, 30);
    assert.ok(recent.summary.total <= all.summary.total);
    assert.equal(recent.summary.students, all.summary.students);
    assert.equal((await api.call('GET', `/api/reports/program/${P.CS.id}?days=7';--`, { token: T.ccis })).body.period_days, 0);
  });
  it('downloads the college report as Excel from a short-lived link, for their own college only', async () => {
    const link = await api.call('POST', '/api/reports/export', { token: T.ccis, body: { college_id: C.eng.id, days: 90 } });
    assert.equal(link.status, 200, JSON.stringify(link.body));
    const file = await api.call('GET', link.body.url);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition'), /advising-report-.*\.xlsx/);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body);
    const names = wb.worksheets.map((w) => w.name);
    assert.deepEqual(names.sort(), ['CS', 'College summary', 'IS']);
    const cells = [];
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => cells.push(String(c.value)))));
    const students = (await api.call('GET', '/api/students', { token: T.faisal })).body;
    for (const st of students) assert.ok(!cells.includes(st.student_no) && !cells.includes(st.name), 'student identity in Excel');
    assert.equal((await api.call('GET', link.body.url.slice(0, -3) + 'abc')).status, 401);
    assert.equal((await api.call('POST', '/api/reports/export', { token: T.faisal, body: { program_id: P.CS.id } })).status, 403);
    assert.equal((await api.call('POST', '/api/reports/export', { token: T.ccis, body: { program_id: P.EE.id } })).status, 404);
  });
  it('a download link stops working once the account is signed out everywhere', async () => {
    const tok = await api.tokenFor('chairman.eng@university.edu');
    const link = (await api.call('POST', '/api/reports/export', { token: tok, body: {} })).body;
    assert.ok(link.url);
    await api.call('PUT', `/api/users/${U['chairman.eng'].id}`, { token: T.admin, body: { active: false } });
    assert.equal((await api.call('GET', link.url)).status, 401);
    await api.call('PUT', `/api/users/${U['chairman.eng'].id}`, { token: T.admin, body: { active: true } });
  });
});

describe('college chairperson: deleting Assistant Chairpersons', () => {
  const add = async (email, program) => (await api.call('POST', '/api/users', { token: T.ccis, body: { name: 'Dr. To Delete', email, password: 'Welcome2026a', role: 'assistant', program_id: program } })).body;
  it('deletes an Assistant Chairperson of their college; the account can no longer sign in', async () => {
    const a = await add('asst.delete1@university.edu', P.CS.id);
    assert.equal((await api.login('asst.delete1@university.edu', 'Welcome2026a')).status, 200);
    const r = await api.call('DELETE', `/api/users/${a.id}`, { token: T.ccis });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await api.login('asst.delete1@university.edu', 'Welcome2026a')).status, 401);
    assert.ok(!(await api.call('GET', '/api/users?role=assistant', { token: T.ccis })).body.some((u) => u.id === a.id));
    const log = (await api.call('GET', '/api/audit?action=user_deleted', { token: T.admin })).body;
    assert.ok(log.some((e) => e.detail.includes('asst.delete1@university.edu')));
  });
  it("cannot delete another college's Assistant Chairperson, faculty, or themselves", async () => {
    const a = await add('asst.delete2@university.edu', P.IS.id);
    assert.equal((await api.call('DELETE', `/api/users/${a.id}`, { token: await api.tokenFor('chairman.eng@university.edu') })).status, 403);
    assert.equal((await api.call('DELETE', `/api/users/${U.huda.id}`, { token: T.ccis })).status, 400);
    assert.equal((await api.call('DELETE', `/api/users/${U['chairman.ccis'].id}`, { token: T.ccis })).status, 400);
    assert.equal((await api.call('DELETE', `/api/users/${a.id}`, { token: T.faisal })).status, 403);
    assert.equal((await api.call('DELETE', '/api/users/99999', { token: T.ccis })).status, 404);
    assert.equal((await api.call('DELETE', `/api/users/${a.id}`, { token: T.admin })).status, 200, 'the Advising Unit may delete one too');
  });
});
