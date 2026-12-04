// Black-box: "Raised by" on a concern is always the teacher who was signed in when it was raised,
// including when several teachers take turns on the same device.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, chairmanToken } from '../helpers/server.js';

let srv, api;
const T = {};
const lina = '441000104'; // advised by Dr. Huda Saleh in the demo data

before(async () => {
  srv = await startServer();
  api = client(srv.base);
});
after(() => srv.stop());

const studentId = async (token, no) =>
  (await api.call('GET', `/api/students/lookup?q=${no}`, { token })).body.find((s) => s.student_no === no).id;
const concern = async (token, id) => (await api.call('GET', `/api/cases/${id}`, { token })).body;
const huda = async () => (await api.call('GET', '/api/cases?student_id=' + T.linaId, { token: T.huda })).body;

describe('who raised a concern', () => {
  it('records Dr. Faisal Noor when he raises a single concern', async () => {
    T.faisal = await api.tokenFor('faisal@university.edu');
    T.huda = await api.tokenFor('huda@university.edu');
    T.linaId = await studentId(T.faisal, lina);
    const r = await api.call('POST', '/api/cases', {
      token: T.faisal, body: { student_id: T.linaId, category: 'low_marks', course: 'Math', marks: '8/30', reason: 'Low score absent' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.raised_by_name, 'Dr. Faisal Noor');
    T.single = r.body.id;
  });

  it('records the right teacher when Yusuf, then Faisal, sign in on the same device and raise for a whole course', async () => {
    // Yusuf signs in and raises for his course.
    T.yusuf = await api.tokenFor('yusuf@university.edu');
    const yc = (await api.call('POST', '/api/courses', { token: T.yusuf, body: { code: 'PHYS 103', name: 'Physics', section: '1' } })).body;
    await api.call('POST', `/api/courses/${yc.id}/students`, { token: T.yusuf, body: { student_no: lina } });
    let r = await api.call('POST', '/api/cases/bulk', { token: T.yusuf, body: { course_id: yc.id, student_ids: [T.linaId], category: 'failed' } });
    assert.equal(r.body.created, 1, JSON.stringify(r.body));
    // Then Faisal signs in on the same device (a new login) and raises for his own course.
    T.faisal2 = await api.tokenFor('faisal@university.edu');
    const fc = (await api.call('POST', '/api/courses', { token: T.faisal2, body: { code: 'MATH 106', name: 'Calculus I', section: '101' } })).body;
    await api.call('POST', `/api/courses/${fc.id}/students`, { token: T.faisal2, body: { student_no: lina } });
    r = await api.call('POST', '/api/cases/bulk', {
      token: T.faisal2, body: { course_id: fc.id, student_ids: [T.linaId], category: 'failed', marks: 'Midterm below 12/30' },
    });
    assert.equal(r.body.created, 1, JSON.stringify(r.body));

    const byCourse = Object.fromEntries((await huda()).map((k) => [k.course, k.raised_by_name]));
    assert.equal(byCourse['PHYS 103 (1) Physics'], 'Dr. Yusuf Ali');
    assert.equal(byCourse['MATH 106 (101) Calculus I'], 'Dr. Faisal Noor');
    assert.equal(byCourse.Math, 'Dr. Faisal Noor');
  });

  it('shows the same name to the advisor and to the teacher who raised it', async () => {
    const forAdvisor = await concern(T.huda, T.single);
    const forRaiser = await concern(T.faisal2, T.single);
    assert.equal(forAdvisor.raised_by_name, 'Dr. Faisal Noor');
    assert.equal(forRaiser.raised_by_name, 'Dr. Faisal Noor');
  });

  it("a teacher's \"Raised by me\" list holds only his own concerns", async () => {
    const mine = (await api.call('GET', '/api/cases?raised=1', { token: T.faisal2 })).body;
    assert.ok(mine.length >= 2);
    assert.ok(mine.every((k) => k.raised_by_name === 'Dr. Faisal Noor'), JSON.stringify(mine.map((k) => k.raised_by_name)));
    const yusufs = (await api.call('GET', '/api/cases?raised=1', { token: T.yusuf })).body;
    assert.ok(yusufs.every((k) => k.raised_by_name === 'Dr. Yusuf Ali'));
  });

  it('the activity log names the same teacher as the concern', async () => {
    const res = await api.call('GET', '/api/audit?limit=500', { token: await chairmanToken(api) });
    const log = Array.isArray(res.body) ? res.body : res.body.rows || res.body.entries;
    const entry = log.find((e) => e.action === 'concern_raised' && String(e.entity_id) === String(T.single));
    assert.equal(entry.user_name, 'Dr. Faisal Noor');
  });
});
