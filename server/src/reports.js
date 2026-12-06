// Program-wise advising reports for college chairmen, assistant chairmen and the Advising Unit.
// Every figure here is a count or an average: no student names, numbers or contact details leave this file.
import ExcelJS from 'exceljs';
import { db } from './db.js';

export const PERIODS = [30, 90, 180, 365];
const CATEGORY_LABEL = {
  low_marks: 'Low marks', failed: 'Failed', absences: 'Absences',
  missing_work: 'Missing work', behaviour: 'Behaviour', other: 'Other',
};
const GPA_BANDS = [
  ['Below 2.00', 0, 2], ['2.00 - 2.99', 2, 3], ['3.00 - 3.99', 3, 4], ['4.00 - 4.49', 4, 4.5], ['4.50 - 5.00', 4.5, 99],
];

/** Days as given in ?days=, or 0 for all time. */
export const periodDays = (v) => (PERIODS.includes(Number(v)) ? Number(v) : 0);

// Concerns of the program raised in the period. `k` is cases, `s` students.
const caseFilter = (days) => `s.program_id = ? ${days ? `AND k.created_at >= datetime('now', '-${days} days')` : ''}`;

const STATUS_SUMS = `
  COUNT(k.id) AS total,
  COALESCE(SUM(k.status = 'resolved'), 0) AS completed,
  COALESCE(SUM(k.status = 'scheduled'), 0) AS booked,
  COALESCE(SUM(k.status = 'open'), 0) AS to_call`;

const pct = (part, whole) => (whole ? Math.round((100 * part) / whole) : null);
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

export function programReport(programId, days) {
  const program = db.prepare(`
    SELECT p.id, p.code, p.name, p.college_id, c.name AS college_name,
           (SELECT u.name FROM users u WHERE u.role = 'assistant' AND u.program_id = p.id AND u.active = 1 LIMIT 1) AS assistant_name
      FROM programs p JOIN colleges c ON c.id = p.college_id WHERE p.id = ?`).get(programId);
  if (!program) return null;
  const f = caseFilter(days);
  const all = (sql, ...extra) => db.prepare(sql).all(programId, ...extra);
  const one = (sql, ...extra) => db.prepare(sql).get(programId, ...extra);

  const students = one(`
    SELECT COUNT(*) AS students,
           COALESCE(SUM(s.faculty_id IS NULL), 0) AS without_advisor,
           COUNT(DISTINCT s.faculty_id) AS advisors
      FROM students s WHERE s.program_id = ?`);
  const cases = one(`
    SELECT ${STATUS_SUMS},
           COUNT(DISTINCT k.student_id) AS students_with_concerns,
           COALESCE(SUM(k.status = 'open' AND k.created_at < datetime('now', '-7 days')), 0) AS waiting_long,
           COALESCE(SUM(k.priority = 'high' AND k.status != 'resolved'), 0) AS urgent_left,
           AVG(CASE WHEN k.status = 'resolved' THEN julianday(k.updated_at) - julianday(k.created_at) END) AS avg_days_to_complete,
           MIN(CASE WHEN k.status = 'open' THEN k.created_at END) AS oldest_open
      FROM cases k JOIN students s ON s.id = k.student_id WHERE ${f}`);
  const calls = one(`
    SELECT COUNT(t.id) AS calls,
           COALESCE(SUM(t.outcome = 'reached'), 0) AS reached,
           COALESCE(SUM(t.outcome = 'no_answer'), 0) AS no_answer,
           COALESCE(SUM(t.outcome = 'left_message'), 0) AS left_message,
           COALESCE(SUM(t.outcome = 'wrong_number'), 0) AS wrong_number
      FROM contacts t JOIN cases k ON k.id = t.case_id JOIN students s ON s.id = k.student_id WHERE ${f}`);
  const appointments = one(`
    SELECT COUNT(a.id) AS total,
           COALESCE(SUM(a.status = 'scheduled'), 0) AS upcoming,
           COALESCE(SUM(a.status = 'completed'), 0) AS completed,
           COALESCE(SUM(a.status = 'no_show'), 0) AS no_show,
           COALESCE(SUM(a.status = 'cancelled'), 0) AS cancelled,
           COALESCE(SUM(a.mode = 'in_person'), 0) AS in_person,
           COALESCE(SUM(a.mode = 'phone'), 0) AS phone,
           COALESCE(SUM(a.mode = 'online'), 0) AS online
      FROM appointments a JOIN cases k ON k.id = a.case_id JOIN students s ON s.id = k.student_id WHERE ${f}`);

  const byReason = all(`
    SELECT k.category, ${STATUS_SUMS}
      FROM cases k JOIN students s ON s.id = k.student_id WHERE ${f}
     GROUP BY k.category ORDER BY total DESC`).map((r) => ({ ...r, label: CATEGORY_LABEL[r.category] || 'Other' }));

  const byAdvisor = all(`
    SELECT s.faculty_id AS id, COALESCE(u.name, 'No advisor assigned') AS name,
           COUNT(DISTINCT s.id) AS advisees,
           COUNT(DISTINCT k.student_id) AS students_with_concerns,
           ${STATUS_SUMS},
           COALESCE(SUM(k.status = 'open' AND k.created_at < datetime('now', '-7 days')), 0) AS waiting_long,
           MIN(CASE WHEN k.status = 'open' THEN k.created_at END) AS oldest_open,
           AVG(CASE WHEN k.status = 'resolved' THEN julianday(k.updated_at) - julianday(k.created_at) END) AS avg_days_to_complete,
           (SELECT COUNT(*) FROM contacts t JOIN cases k2 ON k2.id = t.case_id JOIN students s2 ON s2.id = k2.student_id
             WHERE s2.program_id = s.program_id AND s2.faculty_id IS s.faculty_id
               ${days ? `AND k2.created_at >= datetime('now', '-${days} days')` : ''}) AS calls
      FROM students s
      LEFT JOIN users u ON u.id = s.faculty_id
      LEFT JOIN cases k ON k.student_id = s.id ${days ? `AND k.created_at >= datetime('now', '-${days} days')` : ''}
     WHERE s.program_id = ?
     GROUP BY s.faculty_id
     ORDER BY (COALESCE(SUM(k.status = 'open'), 0) + COALESCE(SUM(k.status = 'scheduled'), 0)) DESC, name`)
    .map((r) => ({ ...r, avg_days_to_complete: round1(r.avg_days_to_complete), pct_completed: pct(r.completed, r.total) }));

  const byCourse = all(`
    SELECT COALESCE(co.code || CASE WHEN co.section != '' THEN ' / ' || co.section ELSE '' END, NULLIF(TRIM(k.course), ''), 'No course given') AS course,
           co.name AS course_name, t.name AS teacher_name,
           COUNT(DISTINCT k.student_id) AS students, ${STATUS_SUMS}
      FROM cases k JOIN students s ON s.id = k.student_id
      LEFT JOIN courses co ON co.id = k.course_id
      LEFT JOIN users t ON t.id = co.teacher_id
     WHERE ${f}
     GROUP BY 1, co.id ORDER BY total DESC, course LIMIT 50`);

  // Group students (not concerns) by a stored detail; blanks are counted as "Not given".
  const studentsBy = (col) => all(`
    SELECT COALESCE(NULLIF(TRIM(s.${col}), ''), 'Not given') AS label, COUNT(DISTINCT s.id) AS students,
           COUNT(DISTINCT k.student_id) AS with_concerns, ${STATUS_SUMS}
      FROM students s LEFT JOIN cases k ON k.student_id = s.id ${days ? `AND k.created_at >= datetime('now', '-${days} days')` : ''}
     WHERE s.program_id = ? GROUP BY 1`);
  const byStatus = studentsBy('academic_status').sort((a, b) => b.students - a.students);
  const byLevel = studentsBy('level').sort((a, b) => (Number(a.label) || 999) - (Number(b.label) || 999) || a.label.localeCompare(b.label));
  const gpaRows = all(`
    SELECT CAST(NULLIF(TRIM(s.gpa), '') AS REAL) AS gpa, COUNT(DISTINCT s.id) AS students,
           COUNT(DISTINCT k.student_id) AS with_concerns, ${STATUS_SUMS}
      FROM students s LEFT JOIN cases k ON k.student_id = s.id ${days ? `AND k.created_at >= datetime('now', '-${days} days')` : ''}
     WHERE s.program_id = ? GROUP BY s.id`);
  const byGpa = [...GPA_BANDS.map(([label]) => label), 'Not given'].map((label) => {
    const band = GPA_BANDS.find((b) => b[0] === label);
    const rows = gpaRows.filter((r) => (band ? r.gpa != null && r.gpa >= band[1] && r.gpa < band[2] : r.gpa == null));
    const add = (k) => rows.reduce((n, r) => n + r[k], 0);
    return { label, students: add('students'), with_concerns: add('with_concerns'), total: add('total'),
      completed: add('completed'), booked: add('booked'), to_call: add('to_call') };
  }).filter((r) => r.students > 0);

  const monthly = all(`
    SELECT strftime('%Y-%m', k.created_at) AS month, COUNT(*) AS raised, COALESCE(SUM(k.status = 'resolved'), 0) AS completed
      FROM cases k JOIN students s ON s.id = k.student_id WHERE ${f}
     GROUP BY 1 ORDER BY 1 DESC LIMIT 12`).reverse();

  return {
    program,
    period_days: days,
    generated_at: new Date().toISOString(),
    summary: {
      ...students,
      ...cases,
      left: cases.booked + cases.to_call,
      pct_completed: pct(cases.completed, cases.total),
      avg_days_to_complete: round1(cases.avg_days_to_complete),
      calls: calls.calls,
      reached: calls.reached,
      pct_reached: pct(calls.reached, calls.calls),
    },
    calls,
    appointments,
    by_reason: byReason,
    by_advisor: byAdvisor,
    by_course: byCourse,
    by_academic_status: byStatus,
    by_level: byLevel,
    by_gpa: byGpa,
    monthly,
  };
}

// ---------- Excel ----------
const HEAD = { bold: true, color: { argb: 'FFFFFFFF' } };
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };

function table(ws, title, columns, rows) {
  if (ws.rowCount) ws.addRow([]);
  ws.addRow([title]).font = { bold: true, size: 12 };
  const head = ws.addRow(columns.map((c) => c[0]));
  head.eachCell((cell) => { cell.font = HEAD; cell.fill = HEAD_FILL; });
  if (!rows.length) ws.addRow(['None in this period']).font = { italic: true };
  for (const r of rows) ws.addRow(columns.map((c) => (typeof c[1] === 'function' ? c[1](r) : r[c[1]] ?? '')));
}

const periodText = (days) => (days ? `Concerns raised in the last ${days} days` : 'All concerns');
const STATUS_COLS = [['Concerns', 'total'], ['Completed', 'completed'], ['Booked', 'booked'], ['To call', 'to_call'],
  ['% completed', (r) => (r.total ? Math.round((100 * r.completed) / r.total) : '')]];

function programSheet(wb, r) {
  const name = `${r.program.code}`.replace(/[*?:\\/[\]]/g, '-').slice(0, 31);
  let sheetName = name;
  for (let i = 2; wb.getWorksheet(sheetName); i++) sheetName = `${name.slice(0, 28)} ${i}`;
  const ws = wb.addWorksheet(sheetName);
  ws.columns = [{ width: 34 }, ...Array(9).fill({ width: 14 })];
  ws.addRow([`${r.program.name} (${r.program.code})`]).font = { bold: true, size: 14 };
  ws.addRow([r.program.college_name]);
  ws.addRow([`Assistant Chairperson: ${r.program.assistant_name || 'not assigned'}`]);
  ws.addRow([periodText(r.period_days)]);
  const s = r.summary;
  table(ws, 'Summary', [['Measure', 'k'], ['Value', 'v']], [
    ['Students', s.students], ['Students without an advisor', s.without_advisor], ['Faculty advisors', s.advisors],
    ['Students with concerns', s.students_with_concerns], ['Concerns raised', s.total], ['Completed', s.completed],
    ['Left (booked + to call)', s.left], ['Booked', s.booked], ['To call', s.to_call], ['% completed', s.pct_completed ?? ''],
    ['Waiting over 7 days', s.waiting_long], ['Urgent and not completed', s.urgent_left],
    ['Average days to complete', s.avg_days_to_complete ?? ''], ['Calls logged', s.calls], ['Calls that reached the student', s.reached],
    ['Appointments completed', r.appointments.completed], ['Appointments missed (no show)', r.appointments.no_show],
    ['Appointments cancelled', r.appointments.cancelled], ['Appointments upcoming', r.appointments.upcoming],
  ].map(([k, v]) => ({ k, v })));
  table(ws, 'By faculty advisor', [['Advisor', 'name'], ['Advisees', 'advisees'], ['With concerns', 'students_with_concerns'],
    ...STATUS_COLS, ['Waiting > 7 days', 'waiting_long'], ['Calls', 'calls'], ['Avg days to complete', 'avg_days_to_complete']], r.by_advisor);
  table(ws, 'By reason', [['Reason', 'label'], ...STATUS_COLS], r.by_reason);
  table(ws, 'By course', [['Course', 'course'], ['Course name', 'course_name'], ['Teacher', 'teacher_name'], ['Students', 'students'], ...STATUS_COLS], r.by_course);
  const group = [['Students', 'students'], ['With concerns', 'with_concerns'], ...STATUS_COLS];
  table(ws, 'By academic status', [['Academic status', 'label'], ...group], r.by_academic_status);
  table(ws, 'By GPA', [['GPA', 'label'], ...group], r.by_gpa);
  table(ws, 'By level', [['Level', 'label'], ...group], r.by_level);
  table(ws, 'By month raised', [['Month', 'month'], ['Raised', 'raised'], ['Completed', 'completed']], r.monthly);
}

export async function collegeWorkbook(college, programIds, days) {
  const reports = programIds.map((id) => programReport(id, days)).filter(Boolean);
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet('College summary');
  ws.columns = [{ width: 34 }, { width: 12 }, ...Array(10).fill({ width: 13 })];
  ws.addRow([`${college.name}: advising report by program`]).font = { bold: true, size: 14 };
  ws.addRow([`${periodText(days)}. Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.`]);
  const rows = reports.map((r) => ({ name: `${r.program.name} (${r.program.code})`, assistant: r.program.assistant_name || '', ...r.summary }));
  const totals = rows.reduce((t, r) => {
    for (const k of ['students', 'advisors', 'students_with_concerns', 'total', 'completed', 'booked', 'to_call', 'waiting_long', 'calls']) t[k] = (t[k] || 0) + r[k];
    return t;
  }, { name: 'All programs', assistant: '' });
  table(ws, 'Programs', [['Program', 'name'], ['Assistant Chairperson', 'assistant'], ['Students', 'students'], ['Advisors', 'advisors'],
    ['With concerns', 'students_with_concerns'], ...STATUS_COLS, ['Waiting > 7 days', 'waiting_long'], ['Calls', 'calls']],
  rows.length ? [...rows, totals] : []);
  if (rows.length) ws.lastRow.font = { bold: true };
  for (const r of reports) programSheet(wb, r);
  return wb.xlsx.writeBuffer();
}
