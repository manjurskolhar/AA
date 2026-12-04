// Black-box: uploading the university's own "Students Information" report (HTML, .xls, PDF, Arabic CSV).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, client } from '../helpers/server.js';
import * as XLSX from 'xlsx';
import { cp1256, uniHtml } from '../helpers/fixtures.js';

const FIX = new URL('../fixtures/', import.meta.url);
let srv, api, T;

before(async () => {
  srv = await startServer();
  api = client(srv.base);
  T = {
    faisal: await api.tokenFor('faisal@university.edu'), // advisor in the College of Computer and Information Sciences
    sara: await api.tokenFor('assistant.cs@university.edu'), // assistant admin, CS program only
  };
});
after(() => srv.stop());

const mine = async (token) => (await api.call('GET', '/api/students', { token })).body;

describe('university report uploads', () => {
  it('adds every student from the HTML report saved as .xls, matching Major to the programs', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'StudentsInformation.xls',
      fs.readFileSync(new URL('students-report.html', FIX)));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.created, 45);
    assert.equal(r.body.skipped, 0);
    const list = await mine(T.faisal);
    const s9 = list.find((s) => s.student_no === '442000009');
    assert.equal(s9.program_code, 'IS');
    assert.equal(list.find((s) => s.student_no === '442000010').program_code, 'CS');
  });
  it('keeps GPA, earned hours, status, campus, major and department on the student record', async () => {
    const s = (await mine(T.faisal)).find((x) => x.student_no === '442000009');
    const rec = (await api.call('GET', `/api/students/${s.id}`, { token: T.faisal })).body;
    assert.equal(rec.gpa, '2.90');
    assert.equal(rec.earned_hours, '90');
    assert.equal(rec.academic_status, 'Academic Warning');
    assert.equal(rec.campus, 'Al-Ahsa');
    assert.equal(rec.major, 'Information Systems');
    assert.equal(rec.department, 'Information Systems');
  });
  it('the PDF of the same report updates the same students instead of adding new ones', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'StudentsInformation.pdf',
      fs.readFileSync(new URL('students-report-chrome.pdf', FIX)));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.created, 0);
    assert.equal(r.body.updated, 45);
  });
  it('explains a Major that matches no program, and keeps the rest', async () => {
    const r = await api.upload('/api/students/upload', T.faisal, 'list.html', uniHtml([
      ['1', '442000101', 'Known Major', 'Al-Ahsa', '2', 'Bachelor of Computer Science', 'CCIS', '', '20', '0500000001', '3.00', 'Regular'],
      ['2', '442000102', 'Unknown Major', 'Al-Ahsa', '2', 'Marine Biology', 'Science', '', '20', '0500000002', '3.00', 'Regular'],
    ]));
    assert.equal(r.body.created, 1);
    assert.equal(r.body.errors.length, 1);
    assert.match(r.body.errors[0].message, /"Marine Biology" does not match a program/);
    assert.equal((await mine(T.faisal)).find((s) => s.student_no === '442000101').program_code, 'CS');
  });
  it('accepts an Arabic CSV in Windows-Arabic encoding with Arabic program names when the program is chosen', async () => {
    const csv = 'الرقم الجامعي,الاسم,الجوال,المعدل التراكمي\n442000201,طالب تجريبي,0501111111,3.10\n';
    const programs = (await api.call('GET', '/api/programs', { token: T.faisal })).body;
    const cs = programs.find((p) => p.code === 'CS');
    const r = await api.upload('/api/students/upload', T.faisal, 'arabic.csv', cp1256(csv), { program_id: cs.id });
    assert.equal(r.body.created, 1, JSON.stringify(r.body));
    const s = (await mine(T.faisal)).find((x) => x.student_no === '442000201');
    assert.equal(s.name, 'طالب تجريبي');
    assert.equal(s.gpa, '3.10');
  });
  it('adds students from a genuine old-format Excel 97-2003 (.xls) file', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Students Information'],
      ['Sequence', 'ID', 'Name', 'Major', 'Mobile', 'GPA', 'Earned Hours', 'Status'],
      [1, 442000401, 'Old Format One', 'Computer Science', 966500000401, 3.4, 30, 'Regular'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const r = await api.upload('/api/students/upload', T.faisal, 'StudentsInformation.xls', XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }));
    assert.equal(r.body.created, 1, JSON.stringify(r.body));
    const s = (await mine(T.faisal)).find((x) => x.student_no === '442000401');
    assert.equal(s.program_code, 'CS');
    assert.equal(s.phone, '966500000401');
  });
  it('a program assistant cannot add another program\'s students from the report', async () => {
    const r = await api.upload('/api/students/upload', T.sara, 'list.html', uniHtml([
      ['1', '442000301', 'Other Program', 'Al-Ahsa', '2', 'Information Systems', 'CCIS', '', '20', '0500000003', '3.00', 'Regular'],
    ]), { faculty_id: (await api.call('GET', '/api/me', { token: T.faisal })).body.id });
    assert.equal(r.body.created, 0);
    assert.match(r.body.errors[0].message, /not yours/);
  });
});
