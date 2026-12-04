// Black-box: the counselling workflow end to end. A course teacher raises a concern, the student's advisor
// calls and counsels them, and the chairman and assistant admins see the status change.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

let srv, api, T, U, S;

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    chair: await chairmanToken(api),
    sara: await api.tokenFor('assistant.cs@university.edu'),
    faisal: await api.tokenFor('faisal@university.edu'),
    huda: await api.tokenFor('huda@university.edu'),
    yusuf: await api.tokenFor('yusuf@university.edu'),
  };
  U = Object.fromEntries((await api.call('GET', '/api/users', { token: T.chair })).body.map((u) => [u.email.split('@')[0], u]));
  S = Object.fromEntries((await api.call('GET', '/api/students/lookup?q=4410', { token: T.yusuf })).body.map((s) => [s.student_no, s]));
});
after(() => srv.stop());

describe('courses', () => {
  let course;
  it('a faculty member adds a course they teach', async () => {
    const r = await api.call('POST', '/api/courses', { token: T.yusuf, body: { code: 'phys 101', name: 'Physics I', section: '1' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.code, 'PHYS 101');
    assert.equal(r.body.teacher_id, U.yusuf.id);
    course = r.body;
    const dup = await api.call('POST', '/api/courses', { token: T.yusuf, body: { code: 'PHYS 101', name: 'Physics I', section: '1' } });
    assert.equal(dup.status, 409);
    assert.equal((await api.call('POST', '/api/courses', { token: T.yusuf, body: { code: 'PHYS 101', name: 'Physics I', section: '2' } })).status, 201);
  });
  it('assistant admins cannot add courses', async () => {
    assert.equal((await api.call('POST', '/api/courses', { token: T.sara, body: { code: 'X', name: 'X' } })).status, 403);
  });
  it('enrols students by ID; unknown IDs are refused', async () => {
    assert.equal((await api.call('POST', `/api/courses/${course.id}/students`, { token: T.yusuf, body: { student_no: '441000101' } })).status, 201);
    assert.equal((await api.call('POST', `/api/courses/${course.id}/students`, { token: T.yusuf, body: { student_no: '441000101' } })).status, 201);
    assert.equal((await api.call('POST', `/api/courses/${course.id}/students`, { token: T.yusuf, body: { student_no: '000' } })).status, 404);
    const list = (await api.call('GET', `/api/courses/${course.id}/students`, { token: T.yusuf })).body;
    assert.equal(list.students.length, 1);
    assert.equal(list.students[0].phone, undefined);
  });
  it('a course list upload enrols known students and adds unknown ones without an advisor', async () => {
    const csv = 'Student ID,Name,Program\n441000102,,\n441000103,,\n441000101,,\n441000901,New Student,EE\n441000902,No Program,\n441000903,Bad Program,XYZ\n';
    const r = await api.upload(`/api/courses/${course.id}/upload`, T.yusuf, 'roster.csv', csv);
    assert.equal(r.status, 200);
    assert.equal(r.body.enrolled, 3);
    assert.equal(r.body.already, 1);
    assert.equal(r.body.created, 1);
    assert.equal(r.body.skipped, 2);
    const fresh = (await api.call('GET', '/api/students/lookup?q=441000901', { token: T.yusuf })).body[0];
    assert.equal(fresh.faculty_id, null);
  });
  it("another teacher cannot see or change someone else's course", async () => {
    assert.equal((await api.call('GET', `/api/courses/${course.id}/students`, { token: T.huda })).status, 404);
    assert.equal((await api.call('POST', `/api/courses/${course.id}/students`, { token: T.huda, body: { student_no: '441000104' } })).status, 404);
    assert.equal((await api.call('DELETE', `/api/courses/${course.id}`, { token: T.huda })).status, 404);
    assert.ok(!(await api.call('GET', '/api/courses', { token: T.huda })).body.some((c) => c.id === course.id));
  });
});

describe('a course teacher raises a concern and the advisor handles it', () => {
  let course, caseId, apptId;
  before(async () => {
    course = (await api.call('GET', '/api/courses', { token: T.yusuf })).body.find((c) => c.code === 'MATH 106');
  });

  it('the concern goes to the advisor, not the teacher', async () => {
    const r = await api.call('POST', '/api/cases', { token: T.yusuf, body: { student_id: S['441000102'].id, course_id: course.id, category: 'failed', marks: '8/40' } });
    assert.equal(r.status, 201);
    caseId = r.body.id;
    assert.equal(r.body.priority, 'high', 'a failed student is high priority');
    assert.equal(r.body.course, 'MATH 106 (101) Calculus I');
    const advisorList = (await api.call('GET', '/api/cases?active=1', { token: T.faisal })).body;
    assert.ok(advisorList.some((k) => k.id === caseId && !k.limited));
    const teacherList = (await api.call('GET', '/api/cases', { token: T.yusuf })).body;
    assert.ok(!teacherList.some((k) => k.id === caseId));
  });
  it("the teacher sees only the status under 'I raised', never the student's contact details", async () => {
    const raised = (await api.call('GET', '/api/cases?raised=1', { token: T.yusuf })).body.find((k) => k.id === caseId);
    assert.equal(raised.limited, true);
    assert.equal(raised.status, 'open');
    for (const field of ['student_phone', 'student_email']) assert.equal(raised[field], undefined, field);
    const detail = (await api.call('GET', `/api/cases/${caseId}`, { token: T.yusuf })).body;
    assert.equal(detail.limited, true);
    assert.equal(detail.contacts, undefined);
    assert.equal(detail.student_phone, undefined);
  });
  it('the advisor sees full details, including the phone number to call', async () => {
    const detail = (await api.call('GET', `/api/cases/${caseId}`, { token: T.faisal })).body;
    assert.equal(detail.limited, false);
    assert.ok(detail.student_phone);
    assert.deepEqual(detail.contacts, []);
  });
  it('unrelated faculty cannot open the concern at all', async () => {
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.huda })).status, 404);
  });
  it('the teacher cannot change the concern, log calls or book appointments', async () => {
    assert.equal((await api.call('PUT', `/api/cases/${caseId}`, { token: T.yusuf, body: { status: 'resolved' } })).status, 404);
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.yusuf, body: { outcome: 'reached' } })).status, 404);
    assert.equal((await api.call('POST', '/api/appointments', { token: T.yusuf, body: { case_id: caseId, scheduled_at: new Date().toISOString() } })).status, 404);
  });
  it('the advisor logs calls', async () => {
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.faisal, body: { outcome: 'no_answer' } })).status, 201);
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.faisal, body: { outcome: 'reached', note: 'Agreed to meet' } })).status, 201);
    assert.equal((await api.call('POST', `/api/cases/${caseId}/contacts`, { token: T.faisal, body: { outcome: 'emailed' } })).status, 400);
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.faisal })).body.contacts.length, 2);
  });
  it('only the advisor books counselling: the chairman and the program assistant cannot', async () => {
    const body = { case_id: caseId, scheduled_at: new Date(Date.now() + 86400_000).toISOString() };
    for (const token of [T.chair, T.sara]) {
      const r = await api.call('POST', '/api/appointments', { token, body });
      assert.equal(r.status, 403, JSON.stringify(r.body));
    }
    assert.match((await api.call('POST', '/api/appointments', { token: T.sara, body })).body.error, /advisor/);
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.faisal })).body.status, 'open');
  });
  it('booking an appointment marks the concern as booked, for the teacher too', async () => {
    assert.equal((await api.call('POST', '/api/appointments', { token: T.faisal, body: { case_id: caseId, scheduled_at: 'not a date' } })).status, 400);
    const when = new Date(Date.now() + 2 * 86400_000).toISOString();
    const r = await api.call('POST', '/api/appointments', { token: T.faisal, body: { case_id: caseId, scheduled_at: when, mode: 'online', location: 'Teams' } });
    assert.equal(r.status, 201);
    apptId = r.body.id;
    assert.equal(r.body.faculty_id, U.faisal.id);
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.yusuf })).body.status, 'scheduled');
    assert.ok((await api.call('GET', '/api/appointments?upcoming=1', { token: T.faisal })).body.some((a) => a.id === apptId));
    assert.equal((await api.call('GET', `/api/appointments/${apptId}`, { token: T.yusuf })).status, 404);
  });
  it('a no-show reopens the concern', async () => {
    await api.call('PUT', `/api/appointments/${apptId}`, { token: T.faisal, body: { status: 'no_show' } });
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.faisal })).body.status, 'open');
  });
  it('completed counselling with a follow-up keeps the concern open', async () => {
    const a = (await api.call('POST', '/api/appointments', { token: T.faisal, body: { case_id: caseId, scheduled_at: new Date().toISOString() } })).body;
    await api.call('PUT', `/api/appointments/${a.id}`, { token: T.faisal, body: { status: 'completed', outcome: 'Study plan agreed', follow_up: true } });
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.faisal })).body.status, 'open');
  });
  it('completed counselling without a follow-up solves the concern', async () => {
    const a = (await api.call('POST', '/api/appointments', { token: T.faisal, body: { case_id: caseId, scheduled_at: new Date().toISOString() } })).body;
    const r = await api.call('PUT', `/api/appointments/${a.id}`, { token: T.faisal, body: { status: 'completed', outcome: 'Back on track' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.outcome, 'Back on track');
    assert.equal((await api.call('GET', `/api/cases/${caseId}`, { token: T.yusuf })).body.status, 'resolved');
  });
  it('rejects unknown statuses and meeting types', async () => {
    assert.equal((await api.call('PUT', `/api/appointments/${apptId}`, { token: T.faisal, body: { status: 'done' } })).status, 400);
    assert.equal((await api.call('PUT', `/api/appointments/${apptId}`, { token: T.faisal, body: { mode: 'carrier pigeon' } })).status, 400);
    assert.equal((await api.call('PUT', `/api/cases/${caseId}`, { token: T.faisal, body: { status: 'closed' } })).status, 400);
  });
});

describe('raising concerns: validation and bulk', () => {
  let course;
  before(async () => {
    course = (await api.call('GET', '/api/courses', { token: T.yusuf })).body.find((c) => c.code === 'MATH 106');
  });
  it('requires a known reason, and a description for "Other"', async () => {
    const raise = (body) => api.call('POST', '/api/cases', { token: T.yusuf, body: { student_id: S['441000101'].id, ...body } });
    assert.equal((await raise({ category: 'lazy' })).status, 400);
    assert.equal((await raise({ category: 'other' })).status, 400);
    assert.equal((await raise({})).status, 400);
    assert.equal((await raise({ category: 'other', reason: 'Seems unwell' })).status, 201);
    assert.equal((await api.call('POST', '/api/cases', { token: T.yusuf, body: { student_id: 99999, category: 'failed' } })).status, 404);
  });
  it("cannot raise a concern against someone else's course", async () => {
    const hudaCourse = (await api.call('GET', '/api/courses', { token: T.huda })).body[0];
    const r = await api.call('POST', '/api/cases', { token: T.yusuf, body: { student_id: S['441000101'].id, course_id: hudaCourse.id, category: 'failed' } });
    assert.equal(r.status, 404);
  });
  it('bulk: one concern per selected student, skipping students not in the course and open duplicates', async () => {
    const ids = [S['441000101'].id, S['441000103'].id, S['441000104'].id];
    const first = await api.call('POST', '/api/cases/bulk', { token: T.yusuf, body: { course_id: course.id, category: 'low_marks', student_ids: [...ids, ids[0], 99999] } });
    assert.equal(first.status, 201);
    assert.equal(first.body.created, 3);
    assert.deepEqual(first.body.skipped.map((s) => s.message), ['Not in this course']);
    const again = await api.call('POST', '/api/cases/bulk', { token: T.yusuf, body: { course_id: course.id, category: 'low_marks', student_ids: ids } });
    assert.equal(again.body.created, 0);
    assert.equal(again.body.skipped.length, 3);
    const huda = (await api.call('GET', '/api/cases?active=1', { token: T.huda })).body;
    assert.ok(huda.some((k) => k.student_no === '441000104' && k.course_id === course.id));
  });
  it('bulk needs at least one and at most 300 students', async () => {
    const bulk = (student_ids) => api.call('POST', '/api/cases/bulk', { token: T.yusuf, body: { course_id: course.id, category: 'failed', student_ids } });
    assert.equal((await bulk([])).status, 400);
    assert.equal((await bulk(Array.from({ length: 301 }, (_, i) => i + 1))).status, 400);
  });
});

describe('status for the chairman and assistant admins', () => {
  const sum = (rows, f) => rows.reduce((n, r) => n + r[f], 0);
  it('the chairman sees each college, with totals that add up', async () => {
    const colleges = (await api.call('GET', '/api/reports/colleges', { token: T.chair })).body;
    assert.equal(colleges.length, 2);
    for (const c of colleges) assert.equal(c.total, c.open + c.scheduled + c.resolved, c.name);
    const d = (await api.call('GET', '/api/dashboard', { token: T.chair })).body.stats;
    assert.equal(sum(colleges, 'total'), d.open_cases + d.scheduled_cases + d.resolved_cases);
  });
  it('the chairman sees each program in a college', async () => {
    const ccis = (await api.call('GET', '/api/reports/colleges', { token: T.chair })).body.find((c) => !c.name.includes('Engineering'));
    const programs = (await api.call('GET', `/api/reports/programs?college_id=${ccis.id}`, { token: T.chair })).body;
    assert.deepEqual(programs.map((p) => p.code).sort(), ['CS', 'IS']);
    assert.equal(sum(programs, 'total'), ccis.total);
    assert.equal(programs.find((p) => p.code === 'CS').assistant_name, 'Dr. Sara Ahmed');
  });
  it('an assistant admin sees only their program, broken down by advisor', async () => {
    const programs = (await api.call('GET', '/api/reports/programs?college_id=999', { token: T.sara })).body;
    assert.deepEqual(programs.map((p) => p.code), ['CS']);
    const advisors = (await api.call('GET', '/api/reports/advisors?program_id=999', { token: T.sara })).body;
    assert.ok(advisors.length > 0);
    assert.ok(advisors.some((a) => a.name === 'Dr. Faisal Noor'));
    assert.equal(sum(advisors, 'total'), programs[0].total);
    for (const a of advisors) assert.equal(a.total, a.open + a.scheduled + a.resolved);
  });
  it('the solved concern shows as resolved for its advisor', async () => {
    const advisors = (await api.call('GET', '/api/reports/advisors', { token: T.sara })).body;
    assert.ok(advisors.find((a) => a.name === 'Dr. Faisal Noor').resolved >= 1);
  });
  it('reports need a program or college for the chairman', async () => {
    assert.equal((await api.call('GET', '/api/reports/advisors', { token: T.chair })).status, 400);
  });
  it('the chairman sees every faculty advisor by program within a college: completed and left', async () => {
    const ccis = (await api.call('GET', '/api/reports/colleges', { token: T.chair })).body.find((c) => !c.name.includes('Engineering'));
    const rows = (await api.call('GET', `/api/reports/advisors?college_id=${ccis.id}`, { token: T.chair })).body;
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => ['CS', 'IS'].includes(r.program_code)));
    assert.equal(sum(rows, 'total'), ccis.total);
    const programs = (await api.call('GET', `/api/reports/programs?college_id=${ccis.id}`, { token: T.chair })).body;
    for (const p of programs) assert.equal(sum(rows.filter((r) => r.program_id === p.id), 'total'), p.total, p.code);
    assert.ok(rows.some((r) => r.name === 'Dr. Faisal Noor' && r.resolved >= 1));
    for (const r of rows) assert.equal(r.student_name, undefined);
    // An assistant admin cannot widen their report to the whole college.
    const sara = (await api.call('GET', `/api/reports/advisors?college_id=${ccis.id}`, { token: T.sara })).body;
    assert.ok(sara.every((r) => r.program_code === 'CS'));
  });
  it('home screen numbers match the lists', async () => {
    const d = (await api.call('GET', '/api/dashboard', { token: T.faisal })).body;
    const open = (await api.call('GET', '/api/cases?status=open', { token: T.faisal })).body.length;
    assert.equal(d.stats.open_cases, open);
    assert.equal(d.stats.students, (await api.call('GET', '/api/students', { token: T.faisal })).body.length);
    const y = (await api.call('GET', '/api/dashboard', { token: T.yusuf })).body;
    assert.equal(y.stats.courses, (await api.call('GET', '/api/courses', { token: T.yusuf })).body.length);
    assert.equal(y.stats.raised_active, (await api.call('GET', '/api/cases?raised=1&active=1', { token: T.yusuf })).body.length);
  });
  it('the activity log records the whole story', async () => {
    const actions = new Set((await api.call('GET', '/api/audit?limit=500', { token: T.chair })).body.map((e) => e.action));
    for (const a of ['login', 'password_changed', 'concern_raised', 'concerns_raised_bulk', 'call_logged', 'appointment_booked', 'appointment_updated', 'course_roster_uploaded']) {
      assert.ok(actions.has(a), a);
    }
  });
});
