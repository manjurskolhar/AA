import '../helpers/env.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { parseStudentSheet, buildTemplate, buildRosterTemplate } from '../../src/excel.js';

async function xlsx(rows, { sheets = 1 } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  for (const r of rows) ws.addRow(r);
  for (let i = 1; i < sheets; i++) wb.addWorksheet(`Extra${i}`).addRow(['ignored']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const csv = (text) => Buffer.from(text, 'utf8');

describe('parseStudentSheet', () => {
  it('reads the standard template columns', async () => {
    const buf = await xlsx([
      ['Student ID', 'Name', 'Program', 'Email', 'Phone', 'Level'],
      ['441000001', 'Ahmed Hassan', 'CS', 'a@s.edu', '+966500000001', '3'],
    ]);
    const { rows, hasProgramColumn } = await parseStudentSheet(buf, 'list.xlsx');
    assert.equal(hasProgramColumn, true);
    assert.equal(rows.length, 1);
    assert.deepEqual({ ...rows[0] }, { _row: 2, student_no: '441000001', name: 'Ahmed Hassan', program: 'CS', email: 'a@s.edu', phone: '+966500000001', level: '3' });
  });
  it('accepts other common header names and finds a header below a title', async () => {
    const buf = await xlsx([
      ['Advisees - Fall semester'],
      [],
      ['Reg. No', 'Full Name', 'Major', 'E-mail Address', 'Mobile Number'],
      [441000002, 'Mona Ibrahim', 'Information Systems', 'm@s.edu', 966511111102],
    ]);
    const { rows } = await parseStudentSheet(buf, 'x.xlsx');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]._row, 4);
    assert.equal(rows[0].student_no, '441000002');
    assert.equal(rows[0].name, 'Mona Ibrahim');
    assert.equal(rows[0].program, 'Information Systems');
    assert.equal(rows[0].email, 'm@s.edu');
    assert.equal(rows[0].phone, '966511111102');
  });
  it('skips empty rows and trims spaces', async () => {
    const buf = await xlsx([['Student ID', 'Name'], ['  441000003 ', '  Khalid  '], [], [null, null], ['441000004', 'Lina']]);
    const { rows, hasProgramColumn } = await parseStudentSheet(buf, 'x.xlsx');
    assert.equal(hasProgramColumn, false);
    assert.deepEqual(rows.map((r) => [r.student_no, r.name]), [['441000003', 'Khalid'], ['441000004', 'Lina']]);
  });
  it('reads formula results, hyperlinks and rich text as plain text', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.addRow(['Student ID', 'Name', 'Email']);
    ws.addRow([{ formula: '441000000+5', result: 441000005 }, { richText: [{ text: 'Sa' }, { text: 'ra' }] },
      { text: 'sara@s.edu', hyperlink: 'mailto:sara@s.edu' }]);
    const { rows } = await parseStudentSheet(Buffer.from(await wb.xlsx.writeBuffer()), 'x.xlsx');
    assert.equal(rows[0].student_no, '441000005');
    assert.equal(rows[0].name, 'Sara');
    assert.equal(rows[0].email, 'sara@s.edu');
  });
  it('reads CSV files', async () => {
    const { rows } = await parseStudentSheet(csv('Student ID,Name,Program\n441000006,Omar Ali,CS\n441000007,"Noor, Fatima",IS\n'), 'list.CSV');
    assert.deepEqual(rows.map((r) => [r.student_no, r.name, r.program]), [['441000006', 'Omar Ali', 'CS'], ['441000007', 'Noor, Fatima', 'IS']]);
  });
  it('uses only the first sheet', async () => {
    const { rows } = await parseStudentSheet(await xlsx([['Student ID', 'Name'], ['1', 'A']], { sheets: 3 }), 'x.xlsx');
    assert.equal(rows.length, 1);
  });
  it('requires Student ID and Name for advisee lists', async () => {
    await assert.rejects(parseStudentSheet(await xlsx([['Student ID', 'Program'], ['1', 'CS']]), 'x.xlsx'), /"Student ID" and "Name"/);
    await assert.rejects(parseStudentSheet(await xlsx([['Name'], ['A']]), 'x.xlsx'), /header row/);
  });
  it('needs only Student ID for course lists', async () => {
    const { rows } = await parseStudentSheet(await xlsx([['ID'], ['441000008']]), 'x.xlsx', { requireName: false });
    assert.equal(rows[0].student_no, '441000008');
    await assert.rejects(parseStudentSheet(await xlsx([['Name'], ['A']]), 'x.xlsx', { requireName: false }), /"Student ID" column/);
  });
  it('rejects a file that is not a spreadsheet', async () => {
    await assert.rejects(parseStudentSheet(Buffer.from('not a zip file'), 'fake.xlsx'));
  });
});

describe('templates', () => {
  it('advisee template has the headers the parser expects and lists programs', async () => {
    const buf = Buffer.from(await buildTemplate([{ code: 'CS', name: 'Computer Science' }, { code: 'IS', name: 'Information Systems' }]));
    const { rows, hasProgramColumn } = await parseStudentSheet(buf, 't.xlsx');
    assert.equal(hasProgramColumn, true);
    assert.equal(rows[0].program, 'CS');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Students', 'Programs']);
    assert.equal(wb.getWorksheet('Programs').rowCount, 3);
  });
  it('course roster template parses as a course list', async () => {
    const { rows } = await parseStudentSheet(Buffer.from(await buildRosterTemplate()), 'r.xlsx', { requireName: false });
    assert.equal(rows.length, 1);
    assert.ok(rows[0].student_no);
  });
});
