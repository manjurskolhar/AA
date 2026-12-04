import '../helpers/env.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import { parseStudentSheet, buildTemplate, buildRosterTemplate, norm } from '../../src/excel.js';
import { cp1256, makePdf, uniPdf } from '../helpers/fixtures.js';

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
    await assert.rejects(parseStudentSheet(await xlsx([['Student ID', 'Program'], ['1', 'CS']]), 'x.xlsx'), /Student ID \(or ID\) column and a Name column/);
    await assert.rejects(parseStudentSheet(await xlsx([['Name'], ['A']]), 'x.xlsx'), /header row/);
  });
  it('needs only Student ID for course lists', async () => {
    const { rows } = await parseStudentSheet(await xlsx([['ID'], ['441000008']]), 'x.xlsx', { requireName: false });
    assert.equal(rows[0].student_no, '441000008');
    await assert.rejects(parseStudentSheet(await xlsx([['Name'], ['A']]), 'x.xlsx', { requireName: false }), /needs a Student ID \(or ID\) column/);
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

describe('university report formats', () => {
  const FIX = new URL('../fixtures/', import.meta.url);
  // The sample reports hold 45 made-up students; student i has these values.
  const expected = (i) => ({
    student_no: String(442000000 + i),
    name: i % 7 === 0 ? 'Ali' : `Student Number ${i} Al-Example`,
    campus: i % 2 ? 'Al-Ahsa' : 'Main Campus',
    program: i % 3 ? 'Computer Science' : 'Information Systems',
    college: 'College of Computer Sciences and Information Technology',
    earned_hours: String((10 * i) % 140),
    gpa: (2 + (i % 20) / 10).toFixed(2),
    status: i % 9 ? 'Regular' : 'Academic Warning',
  });
  const checkAll = (rows) => {
    assert.equal(rows.length, 45);
    rows.forEach((r, k) => {
      const want = expected(k + 1);
      for (const f of Object.keys(want)) assert.equal(r[f], want[f], `student ${k + 1} ${f}`);
    });
  };

  it('reads the HTML "Students Information" report, also when saved as .xls', async () => {
    const buf = fs.readFileSync(new URL('students-report.html', FIX));
    checkAll((await parseStudentSheet(buf, 'report.html')).rows);
    checkAll((await parseStudentSheet(buf, 'report.xls')).rows);
  });
  it('reads the same report printed to PDF by Chrome (5 pages, wrapped cells, rows split by page breaks)', async () => {
    const { rows, columns } = await parseStudentSheet(fs.readFileSync(new URL('students-report-chrome.pdf', FIX)), 'r.pdf');
    assert.deepEqual(columns, ['student_no', 'name', 'campus', 'level', 'program', 'college', 'department', 'earned_hours', 'phone', 'gpa', 'status']);
    checkAll(rows);
  });
  it('rebuilds a PDF table: wrapped headings, short and long names, wrapped cells, second page, footers', async () => {
    const coll = ['College of Computer Sciences', 'and Information Technology'];
    const pdf = uniPdf([
      [['1', '442000001', 'Ali', 'Al-Ahsa', '5', 'Computer Science', coll, 'Computer Science', '98', '0501234567', '3.25', 'Regular'],
        ['2', '442000002', 'Abdullah Mohammed Al-Qahtani', 'Al-Ahsa', '7', 'Information Systems', 'CCSIT', 'IS', '120', '0559876543', '4.10', 'Regular']],
      [['3', '442000003', 'Sara Ali', 'Al-Ahsa', '3', 'Computer Science', 'CCSIT', 'CS', '45', '0533333333', '2.80', 'Warning']],
    ]);
    const { rows } = await parseStudentSheet(pdf, 'list.pdf');
    assert.equal(rows.length, 3);
    assert.deepEqual({ ...rows[0], _row: undefined }, {
      _row: undefined, student_no: '442000001', name: 'Ali', campus: 'Al-Ahsa', level: '5', program: 'Computer Science',
      college: 'College of Computer Sciences and Information Technology', department: 'Computer Science',
      earned_hours: '98', phone: '0501234567', gpa: '3.25', status: 'Regular',
    });
    assert.equal(rows[1].name, 'Abdullah Mohammed Al-Qahtani');
    assert.equal(rows[2].student_no, '442000003');
    assert.equal(rows[2].status, 'Warning');
  });
  it('explains a PDF that is only a scanned image', async () => {
    await assert.rejects(parseStudentSheet(makePdf([[]]), 's.pdf'), /scanned image/);
  });
  for (const bookType of ['biff8', 'xls', 'ods']) {
    it(`reads a genuine ${bookType === 'ods' ? 'OpenDocument (.ods)' : `old binary Excel (${bookType})`} sheet`, async () => {
      const ws = XLSX.utils.aoa_to_sheet([
        ['Students Information'],
        [],
        ['م', 'الرقم الجامعي', 'الاسم', 'التخصص', 'الجوال', 'المعدل', 'Earned Hours', 'Status'],
        [1, 442000030, 'Huda Saleh', 'Computer Science', 966501234567, 2.9, 64, 'Regular'],
        [2, 442000031, 'Omar Khalid', 'Information Systems', 966509876543, 3.25, 98, 'Academic Warning'],
      ]);
      for (const ref of ['F4', 'F5']) ws[ref].z = '0.00';
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Students');
      const buf = XLSX.write(wb, { type: 'buffer', bookType });
      const { rows } = await parseStudentSheet(buf, `list.${bookType === 'ods' ? 'ods' : 'xls'}`);
      assert.equal(rows.length, 2);
      assert.deepEqual({ ...rows[0] }, {
        _row: 4, student_no: '442000030', name: 'Huda Saleh', program: 'Computer Science', phone: '966501234567',
        // SheetJS's .ods writer drops the 0.00 number format, so that test file holds a plain 2.9.
        gpa: bookType === 'ods' ? '2.9' : '2.90', earned_hours: '64', status: 'Regular',
      });
      assert.equal(rows[1].gpa, '3.25');
      assert.equal(rows[1].status, 'Academic Warning');
    });
  }
  it('reports a damaged old-format .xls instead of crashing', async () => {
    const biff = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]);
    await assert.rejects(parseStudentSheet(biff, 'old.xls'));
  });
  it('reads Arabic headings in a Windows-Arabic CSV, with letter variants and a different separator', async () => {
    const text = 'تقرير الطلاب\nالرقم الجامعى;اسم الطالب;التخصص;الجوال;المعدل التراكمى;الحالة;الساعات المكتسبة\n'
      + '442000010;محمد أحمد;علوم الحاسب;0501112222;3.75;منتظم;64\n';
    const { rows } = await parseStudentSheet(cp1256(text), 'arabic.csv');
    assert.equal(rows.length, 1);
    assert.deepEqual({ ...rows[0] }, {
      _row: 3, student_no: '442000010', name: 'محمد أحمد', program: 'علوم الحاسب', phone: '0501112222',
      gpa: '3.75', status: 'منتظم', earned_hours: '64',
    });
  });
  it('finds the header deep in an .xlsx, on a later sheet, with Arabic headings and numeric cells', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Cover').addRow(['Kingdom of Saudi Arabia']);
    const ws = wb.addWorksheet('Students');
    for (let i = 0; i < 12; i++) ws.addRow([`Title line ${i}`]);
    ws.addRow(['م', 'الرقم الجامعي', 'الاسم', 'المستوى', 'المعدل', 'الجوال']);
    ws.addRow([1, 442000020, 'Huda', 4, 3.5, 966501234567]);
    const { rows } = await parseStudentSheet(Buffer.from(await wb.xlsx.writeBuffer()), 'x.xlsx');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].student_no, '442000020');
    assert.equal(rows[0].gpa, '3.5');
    assert.equal(rows[0].phone, '966501234567');
  });
  it('compares names ignoring case, spacing and Arabic letter forms', () => {
    assert.equal(norm('Earned  Hours'), norm('earned-hours'));
    assert.equal(norm('الرقم الجامعى'), norm('الرقم الجامعي'));
    assert.equal(norm('إدارة'), norm('اداره'));
  });
});
