// Acceptance test cases: one college set up the way the College of Applied Medical Sciences is, taken through a
// whole advising term by every role, over HTTP against a fresh server. Each case is numbered (TC-xx) for the
// test report. All names and numbers are made up.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

const PW = 'Welcome2026a';
const NEW_PW = 'Changed2026b';
let srv, api;
const T = {}; // tokens
const P = {}; // programs by code
const S = {}; // students by number
let college, course, caseId, apptId, newFaculty;

/** First sign-in of an account created by someone else: change the temporary password, sign in again. */
async function firstSignIn(email) {
  const token = await api.tokenFor(email, PW);
  const r = await api.call('POST', '/api/me/password', { token, body: { current_password: PW, new_password: NEW_PW } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return api.tokenFor(email, NEW_PW);
}

// The university's "Academic Advising" report: advisor block, then the student table.
const advisingReport = (email, rows) => `<html><body><h1>Academic Advising</h1>
<h2>Academic Advisor Info</h2><table border="1">
<tr><td>ID</td><td>200001</td></tr><tr><td>Name</td><td></td></tr>
<tr><td>College</td><td>Applied Medical Sciences</td></tr><tr><td>Department</td><td>Health Informatics</td></tr>
<tr><td>E-Mail</td><td>${email}</td></tr><tr><td>Current Term</td><td>1448 الفصل الأول</td></tr>
</table><h2>Students Information</h2><table border="1">
<tr><th>Sequence</th><th>ID</th><th>Name</th><th>Campus</th><th>Level</th><th>Major</th><th>College</th><th>Department</th><th>Earned<br>Hours</th><th>Mobile</th><th>GPA</th><th>Status</th></tr>
${rows.map(([no, name, major, gpa, status], i) => `<tr><td>${i + 1}</td><td>${no}</td><td>${name}</td><td>MALE - TEST</td><td>Bachelor</td>
<td>${major}</td><td>Applied Medical Sciences</td><td>${major}</td><td>${gpa ? 90 : ''}</td><td>05099900${String(i).padStart(2, '0')}</td>
<td>${gpa}</td><td><img src="s.gif" alt="${status}"></td></tr>`).join('\n')}
</table></body></html>`;

const STUDENTS = [
  ['330000001', 'Acceptance Student One', 'Health Informatics', '3.98', 'Regular'],
  ['330000002', 'Acceptance Student Two', 'Health Informatics', '2.10', 'Academic Warning'],
  ['330000003', 'Acceptance Student Three', '', '', ''],
  ['330000004', 'Acceptance Student Four', 'Public Health', '3.10', 'Regular'],
  ['330000005', 'Acceptance Student Five', 'Bachelor of Nursing', '1.90', 'Academic Probation'],
];

/** Fails if any student's name or university number appears in a response the leaders see. */
function assertNoStudentIdentity(text, label) {
  for (const [no, name] of STUDENTS) {
    assert.ok(!text.includes(no), `${label}: student number ${no} leaked`);
    assert.ok(!text.includes(name), `${label}: student name leaked`);
  }
}

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T.admin = await chairmanToken(api);
});
after(() => srv.stop());

describe('A. Setting up a college', () => {
  it('TC-01 the Advising Unit adds a college with its programs and their other names', async () => {
    college = (await api.call('POST', '/api/colleges', { token: T.admin, body: { name: 'College of Applied Medical Sciences' } })).body;
    for (const [code, aliases] of [['BSN', 'Nursing, Bachelor of Nursing'], ['HIMT', 'Health Informatics'], ['PH', 'Public Health'], ['CN', 'Clinical Nutrition']]) {
      const r = await api.call('POST', '/api/programs', { token: T.admin, body: { college_id: college.id, code, name: code, aliases } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      P[code] = r.body;
    }
    const clash = await api.call('POST', '/api/programs', { token: T.admin, body: { college_id: college.id, code: 'NUR', name: 'Nursing' } });
    assert.equal(clash.status, 409, 'a name already used by BSN is refused');
  });
  it('TC-02 the Advising Unit adds the college chairman, who must change the temporary password', async () => {
    const r = await api.call('POST', '/api/users', { token: T.admin, body: { name: 'Dr. Acceptance Chair', email: 'chair.ams.at@university.edu', password: PW, role: 'chairman', college_id: college.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const first = await api.login('chair.ams.at@university.edu', PW);
    assert.equal(first.body.user.must_change_password, true);
    T.chair = await firstSignIn('chair.ams.at@university.edu');
  });
  it('TC-03 the chairman adds an Assistant Chairman for HIMT and a BSN faculty member', async () => {
    const asst = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'Dr. HIMT Assistant', email: 'asst.himt.at@university.edu', password: PW, role: 'assistant', program_id: P.HIMT.id } });
    assert.equal(asst.status, 201, JSON.stringify(asst.body));
    const fac = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'Dr. BSN Teacher', email: 'bsn.teacher.at@university.edu', password: PW, role: 'faculty', program_id: P.BSN.id } });
    assert.equal(fac.status, 201);
    assert.equal(fac.body.program_id, P.BSN.id);
    const noProgram = await api.call('POST', '/api/users', { token: T.chair, body: { name: 'X', email: 'x.at@university.edu', password: PW, role: 'faculty' } });
    assert.equal(noProgram.status, 400, 'faculty need a program');
    T.asst = await firstSignIn('asst.himt.at@university.edu');
    T.teacher = await firstSignIn('bsn.teacher.at@university.edu');
  });
});

describe('B. Faculty registration', () => {
  it('TC-04 a faculty member registers for HIMT and cannot sign in until approved', async () => {
    const r = await api.call('POST', '/api/public/register', { body: { name: 'Dr. HIMT Advisor', email: 'himt.advisor.at@university.edu', password: PW, program_id: P.HIMT.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const login = await api.login('himt.advisor.at@university.edu', PW);
    assert.equal(login.status, 403);
    assert.match(login.body.error, /waiting for approval/);
  });
  it('TC-05 the HIMT Assistant Chairman sees and approves the request; the faculty member signs in to HIMT', async () => {
    const dash = (await api.call('GET', '/api/dashboard', { token: T.asst })).body.stats;
    assert.equal(dash.registrations_pending, 1);
    newFaculty = (await api.call('GET', '/api/registrations', { token: T.asst })).body.find((u) => u.email === 'himt.advisor.at@university.edu');
    assert.ok(newFaculty);
    assert.equal((await api.call('POST', `/api/registrations/${newFaculty.id}/approve`, { token: T.asst })).status, 200);
    const login = await api.login('himt.advisor.at@university.edu', PW);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.program_id, P.HIMT.id);
    T.advisor = login.body.token;
  });
});

describe('C. Uploading the university advising report', () => {
  it('TC-06 another faculty member cannot import the advisor\'s list', async () => {
    const r = await api.upload('/api/students/upload', T.teacher, 'advising.xls', advisingReport('himt.advisor.at@university.edu', STUDENTS), { dry_run: 'true' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /belongs to the advisor/);
  });
  it('TC-07 the advisor checks, then imports the report; programs come from other names and the advisor block', async () => {
    const file = advisingReport('himt.advisor.at@university.edu', STUDENTS);
    const check = await api.upload('/api/students/upload', T.advisor, 'advising.xls', file, { dry_run: 'true' });
    assert.equal(check.status, 200, JSON.stringify(check.body));
    assert.equal(check.body.created, 5, JSON.stringify(check.body.errors));
    assert.equal(check.body.sheet_advisor.program, 'HIMT');
    assert.equal((await api.call('GET', '/api/students', { token: T.advisor })).body.length, 0, 'checking saves nothing');
    const done = await api.upload('/api/students/upload', T.advisor, 'advising.xls', file);
    assert.equal(done.body.created, 5);
    const list = (await api.call('GET', '/api/students', { token: T.advisor })).body;
    for (const s of list) S[s.student_no] = s;
    assert.deepEqual(Object.fromEntries(list.map((s) => [s.student_no, s.program_code])),
      { 330000001: 'HIMT', 330000002: 'HIMT', 330000003: 'HIMT', 330000004: 'PH', 330000005: 'BSN' });
    assert.equal(S['330000002'].academic_status, 'Academic Warning');
    assert.equal(S['330000002'].gpa, '2.10');
  });
  it('TC-08 importing the same report again updates and never duplicates', async () => {
    const again = await api.upload('/api/students/upload', T.advisor, 'advising.xls', advisingReport('himt.advisor.at@university.edu', STUDENTS));
    assert.equal(again.body.created, 0);
    assert.equal(again.body.updated, 5);
    assert.equal((await api.call('GET', '/api/students', { token: T.advisor })).body.length, 5);
  });
});

describe('D. A concern from a course teacher, handled by the advisor', () => {
  it('TC-09 the BSN teacher adds a course and its student list', async () => {
    course = (await api.call('POST', '/api/courses', { token: T.teacher, body: { code: 'HIMT 201', name: 'Health Data', section: '1' } })).body;
    const r = await api.upload(`/api/courses/${course.id}/upload`, T.teacher, 'roster.csv', 'Student ID\n330000001\n330000002\n330000005\n');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.enrolled, 3);
  });
  it('TC-10 the teacher raises a concern; it goes to the advisor, and the teacher sees no contact details', async () => {
    const r = await api.call('POST', '/api/cases', { token: T.teacher, body: { student_id: S['330000002'].id, course_id: course.id, category: 'failed', marks: '9/40' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    caseId = r.body.id;
    assert.equal(r.body.priority, 'high');
    assert.ok((await api.call('GET', '/api/cases?active=1', { token: T.advisor })).body.some((k) => k.id === caseId));
    const seen = (await api.call('GET', `/api/cases/${caseId}`, { token: T.teacher })).body;
    assert.equal(seen.limited, true);
    assert.equal(seen.student_phone, undefined);
  });
  it('TC-11 only the advisor books counselling: teacher, Assistant Chairman and chairman cannot', async () => {
    const body = { case_id: caseId, scheduled_at: new Date(Date.now() + 86400_000).toISOString() };
    assert.equal((await api.call('POST', '/api/appointments', { token: T.teacher, body })).status, 404);
    assert.equal((await api.call('POST', '/api/appointments', { token: T.asst, body })).status, 403);
    assert.equal((await api.call('POST', '/api/appointments', { token: T.chair, body })).status, 403);
  });
  it('TC-12 the advisor logs calls, books, and completes the counselling; the concern is completed', async () => {
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.advisor, body: { outcome: 'no_answer' } })).status, 201);
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.advisor, body: { outcome: 'reached' } })).status, 201);
    const appt = await api.call('POST', '/api/appointments', { token: T.advisor, body: { case_id: caseId, scheduled_at: new Date().toISOString(), mode: 'in_person', location: 'Office 1' } });
    assert.equal(appt.status, 201, JSON.stringify(appt.body));
    apptId = appt.body.id;
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.teacher })).body.status, 'scheduled');
    await api.call('PUT', `/api/appointments/${apptId}`, { token: T.advisor, body: { status: 'completed', outcome: 'Study plan agreed' } });
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.teacher })).body.status, 'resolved');
  });
  it('TC-13 a second concern stays waiting, for the reports', async () => {
    const r = await api.call('POST', '/api/cases', { token: T.advisor, body: { student_id: S['330000003'].id, category: 'absences', reason: 'Missed four lectures' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });
});

describe('E. Reports for the chairman and Assistant Chairman', () => {
  it('TC-14 the chairman sees no student records at all', async () => {
    for (const path of ['/api/students', `/api/students/${S['330000002'].id}`, '/api/cases', `/api/cases/${caseId}`, '/api/appointments', '/api/courses']) {
      assert.equal((await api.call('GET', path, { token: T.chair })).status, 403, path);
    }
  });
  it('TC-15 the chairman\'s HIMT report counts the term correctly, with no student identity', async () => {
    const r = await api.call('GET', `/api/reports/program/${P.HIMT.id}`, { token: T.chair });
    assert.equal(r.status, 200);
    const { summary: s } = r.body;
    assert.equal(s.students, 3);
    assert.equal(s.total, 2);
    assert.equal(s.completed, 1);
    assert.equal(s.left, 1);
    assert.equal(s.pct_completed, 50);
    assert.equal(s.calls, 2);
    assert.equal(s.reached, 1);
    assert.equal(r.body.appointments.completed, 1);
    assert.deepEqual(r.body.by_reason.map((x) => x.label).sort(), ['Absences', 'Failed']);
    const advisor = r.body.by_advisor.find((a) => a.name === 'Dr. HIMT Advisor');
    assert.equal(advisor.advisees, 3);
    assert.equal(advisor.completed, 1);
    const courseRow = r.body.by_course.find((c) => c.course.startsWith('HIMT 201'));
    assert.equal(courseRow.teacher_name, 'Dr. BSN Teacher');
    assert.equal(r.body.by_academic_status.find((g) => g.label === 'Academic Warning').with_concerns, 1);
    assertNoStudentIdentity(JSON.stringify(r.body), 'program report');
  });
  it('TC-16 the college summary on Progress agrees with the program reports', async () => {
    const programs = (await api.call('GET', '/api/reports/programs', { token: T.chair })).body;
    for (const p of programs) {
      const rep = (await api.call('GET', `/api/reports/program/${p.id}`, { token: T.chair })).body.summary;
      assert.equal(rep.total, p.total, p.code);
      assert.equal(rep.completed, p.resolved, p.code);
    }
  });
  it('TC-17 the chairman downloads the college report in Excel: a sheet per program, no student identity', async () => {
    const link = await api.call('POST', '/api/reports/export', { token: T.chair, body: { days: 90 } });
    assert.equal(link.status, 200);
    const file = await api.call('GET', link.body.url);
    assert.equal(file.status, 200);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body);
    assert.deepEqual(wb.worksheets.map((w) => w.name).sort(), ['BSN', 'CN', 'College summary', 'HIMT', 'PH']);
    const cells = [];
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => cells.push(String(c.value)))));
    assertNoStudentIdentity(cells.join('\n'), 'Excel');
  });
  it('TC-18 the Assistant Chairman sees the HIMT report only', async () => {
    assert.equal((await api.call('GET', `/api/reports/program/${P.HIMT.id}`, { token: T.asst })).status, 200);
    assert.equal((await api.call('GET', `/api/reports/program/${P.BSN.id}`, { token: T.asst })).status, 404);
  });
  it('TC-19 another college\'s chairman sees nothing of this college', async () => {
    const other = await api.tokenFor('chairman.ccis@university.edu');
    assert.equal((await api.call('GET', `/api/reports/program/${P.HIMT.id}`, { token: other })).status, 404);
    assert.ok(!(await api.call('GET', '/api/reports/programs', { token: other })).body.some((p) => p.id === P.HIMT.id));
    assert.equal((await api.call('GET', '/api/registrations', { token: other })).body.length, 0);
  });
});

describe('F. Account changes and the activity log', () => {
  it('TC-20 the chairman moves the BSN teacher to CN; another college\'s program is refused', async () => {
    const teacher = (await api.call('GET', '/api/users?role=faculty', { token: T.chair })).body.find((u) => u.email === 'bsn.teacher.at@university.edu');
    const moved = await api.call('PUT', `/api/users/${teacher.id}`, { token: T.chair, body: { program_id: P.CN.id } });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.program_id, P.CN.id);
    const cs = (await api.call('GET', '/api/programs?college_id=1', { token: T.admin })).body[0];
    assert.equal((await api.call('PUT', `/api/users/${teacher.id}`, { token: T.chair, body: { program_id: cs.id } })).status, 403);
  });
  it('TC-21 a deactivated advisor is signed out, cannot sign in, and their download links stop working', async () => {
    const link = (await api.call('POST', '/api/reports/export', { token: T.asst, body: {} })).body.url;
    const asst = (await api.call('GET', '/api/users?role=assistant', { token: T.chair })).body.find((u) => u.email === 'asst.himt.at@university.edu');
    assert.equal((await api.call('PUT', `/api/users/${asst.id}`, { token: T.chair, body: { active: false } })).status, 200);
    assert.equal((await api.call('GET', '/api/dashboard', { token: T.asst })).status, 401);
    assert.equal((await api.login('asst.himt.at@university.edu', NEW_PW)).status, 403);
    assert.equal((await api.call('GET', link)).status, 401);
  });
  it('TC-22 the activity log records the term\'s key actions', async () => {
    const log = (await api.call('GET', '/api/audit?limit=500', { token: T.admin })).body.map((e) => e.action);
    for (const action of ['registration_requested', 'registration_approved', 'advisees_uploaded', 'concern_raised',
      'report_exported', 'user_program_changed', 'user_deactivated']) {
      assert.ok(log.includes(action), `missing ${action}`);
    }
  });
});
