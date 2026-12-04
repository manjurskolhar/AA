import ExcelJS from 'exceljs';

export const TEMPLATE_COLUMNS = [
  { header: 'Student ID', key: 'student_no', width: 16 },
  { header: 'Name', key: 'name', width: 28 },
  { header: 'Program', key: 'program', width: 22 },
  { header: 'Email', key: 'email', width: 30 },
  { header: 'Phone', key: 'phone', width: 18 },
  { header: 'Level', key: 'level', width: 10 },
];

// Header text (lower-cased, spaces/punctuation removed) -> field.
const ALIASES = {
  studentid: 'student_no', studentno: 'student_no', studentnumber: 'student_no', id: 'student_no',
  universityid: 'student_no', regno: 'student_no', registrationno: 'student_no', rollno: 'student_no',
  name: 'name', studentname: 'name', fullname: 'name',
  program: 'program', programme: 'program', programcode: 'program', major: 'program', department: 'program',
  email: 'email', emailaddress: 'email', mail: 'email',
  phone: 'phone', mobile: 'phone', phonenumber: 'phone', mobilenumber: 'phone', contact: 'phone',
  level: 'level', year: 'level', semester: 'level',
};

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function cellText(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text).trim(); // hyperlink
    if (v.richText) return v.richText.map((r) => r.text).join('').trim();
    if (v.result != null) return String(v.result).trim(); // formula
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v).trim();
}

/** Read the first sheet of an .xlsx or .csv buffer into row objects. */
export async function parseStudentSheet(buffer, filename = '', { requireName = true } = {}) {
  const wb = new ExcelJS.Workbook();
  if (filename.toLowerCase().endsWith('.csv')) {
    const { Readable } = await import('node:stream');
    await wb.csv.read(Readable.from(buffer.toString('utf8')));
  } else {
    await wb.xlsx.load(buffer);
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('The file has no sheets');

  // Find the header row within the first 10 rows.
  let headerRow = null;
  let map = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const m = {};
    ws.getRow(r).eachCell((cell, col) => {
      const field = ALIASES[norm(cellText(cell))];
      if (field && !Object.values(m).includes(field)) m[col] = field;
    });
    const fields = Object.values(m);
    if (fields.includes('student_no') && (!requireName || fields.includes('name'))) {
      headerRow = r;
      map = m;
      break;
    }
  }
  if (!headerRow) {
    throw new Error(requireName
      ? 'Could not find the header row. The sheet needs at least "Student ID" and "Name" columns.'
      : 'Could not find the header row. The sheet needs a "Student ID" column.');
  }

  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = { _row: r };
    for (const [col, field] of Object.entries(map)) obj[field] = cellText(row.getCell(Number(col)));
    if (Object.entries(obj).some(([k, v]) => k !== '_row' && v)) rows.push(obj);
  }
  return { rows, hasProgramColumn: Object.values(map).includes('program') };
}

export async function buildTemplate(programs) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Students');
  ws.columns = TEMPLATE_COLUMNS;
  ws.getRow(1).font = { bold: true };
  ws.addRow({ student_no: '441000001', name: 'Example Student', program: programs[0]?.code || 'CS', email: 'student@example.edu', phone: '+966500000000', level: '3' });

  const ref = wb.addWorksheet('Programs');
  ref.columns = [
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Program', key: 'name', width: 40 },
  ];
  ref.getRow(1).font = { bold: true };
  programs.forEach((p) => ref.addRow({ code: p.code, name: p.name }));
  return wb.xlsx.writeBuffer();
}

/** Course roster: Student ID is enough for students already in the system; Name and Program let new ones be added. */
export async function buildRosterTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Course roster');
  ws.columns = [
    { header: 'Student ID', key: 'student_no', width: 16 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Program', key: 'program', width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRow({ student_no: '441000101', name: 'Example Student', program: 'CS' });
  return wb.xlsx.writeBuffer();
}
