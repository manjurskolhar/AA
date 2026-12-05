import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { db, tx } from './db.js';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@university.edu';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
// Demo accounts made by `npm run seed` share this password.
export const DEMO_PASSWORD = 'Demo@1234';

/** Create the first administrator (the Chairman of the Academic Advising Unit) if the database has none. */
export function ensureAdmin() {
  // An admin still on the built-in default password must choose a new one at next sign-in.
  for (const a of db.prepare("SELECT id, password_hash FROM users WHERE role = 'admin' AND must_change_password = 0").all()) {
    if (bcrypt.compareSync('ChangeMe123!', a.password_hash)) db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(a.id);
  }
  const n = db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin'").get().n;
  if (n) return;
  db.prepare("INSERT INTO users (name, email, password_hash, role, must_change_password) VALUES (?, ?, ?, 'admin', 1)")
    .run('Administrator, Academic Advising Unit', ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10));
  console.log(`Created the Academic Advising Unit administrator account ${ADMIN_EMAIL} (password from ADMIN_PASSWORD or the default in src/seed.js). Change it after signing in.`);
}

function seedDemo() {
  ensureAdmin();
  if (db.prepare('SELECT COUNT(*) n FROM colleges').get().n) {
    console.log('Demo data skipped: colleges already exist.');
    return;
  }
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  tx(() => {
    const college = (name) => db.prepare('INSERT INTO colleges (name) VALUES (?)').run(name).lastInsertRowid;
    const program = (c, name, code) => db.prepare('INSERT INTO programs (college_id, name, code) VALUES (?, ?, ?)').run(c, name, code).lastInsertRowid;
    const user = (name, email, role, c, p, phone) =>
      db.prepare('INSERT INTO users (name, email, phone, password_hash, role, college_id, program_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(name, email, phone, hash, role, c, p).lastInsertRowid;
    const student = (no, name, p, f, phone) =>
      db.prepare('INSERT INTO students (student_no, name, email, phone, level, program_id, faculty_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(no, name, `${no}@student.university.edu`, phone, '3', p, f).lastInsertRowid;

    const ccis = college('College of Computer and Information Sciences');
    const eng = college('College of Engineering');
    const cs = program(ccis, 'Computer Science', 'CS');
    const is = program(ccis, 'Information Systems', 'IS');
    const ee = program(eng, 'Electrical Engineering', 'EE');

    user('Dr. Nasser Al-Harbi', 'chairman.ccis@university.edu', 'chairman', ccis, null, '+966500000091');
    user('Dr. Reem Al-Qahtani', 'chairman.eng@university.edu', 'chairman', eng, null, '+966500000092');
    user('Dr. Sara Ahmed', 'assistant.cs@university.edu', 'assistant', ccis, cs, '+966500000101');
    user('Dr. Omar Khalid', 'assistant.ee@university.edu', 'assistant', eng, ee, '+966500000102');
    const f1 = user('Dr. Faisal Noor', 'faisal@university.edu', 'faculty', ccis, null, '+966500000201');
    const f2 = user('Dr. Huda Saleh', 'huda@university.edu', 'faculty', ccis, null, '+966500000202');
    const f3 = user('Dr. Yusuf Ali', 'yusuf@university.edu', 'faculty', eng, null, '+966500000203');

    const s1 = student('441000101', 'Ahmed Hassan', cs, f1, '+966511111101');
    const s2 = student('441000102', 'Mona Ibrahim', cs, f1, '+966511111102');
    const s3 = student('441000103', 'Khalid Saeed', is, f1, '+966511111103');
    const s4 = student('441000104', 'Lina Mahmoud', cs, f2, '+966511111104');

    // Courses each faculty member teaches; their students come from different programs and advisors.
    const course = (teacher, code, name, section, students) => {
      const id = db.prepare('INSERT INTO courses (teacher_id, code, name, section) VALUES (?, ?, ?, ?)').run(teacher, code, name, section).lastInsertRowid;
      for (const st of students) db.prepare('INSERT INTO enrollments (course_id, student_id) VALUES (?, ?)').run(id, st);
    };
    course(f3, 'MATH 106', 'Calculus I', '101', [s1, s2, s3, s4]);
    course(f2, 'CSC 212', 'Data Structures', '201', [s1, s2, s4]);
    course(f1, 'IS 230', 'Databases', '301', [s3]);

    // Concerns are raised by course teachers; the student's advisor handles them.
    const kase = (s, by, course, marks, category, reason, priority, status) =>
      db.prepare('INSERT INTO cases (student_id, raised_by, course, marks, category, reason, priority, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(s, by, course, marks, category, reason, priority, status).lastInsertRowid;
    kase(s1, f2, 'CSC 212 Data Structures', '9/30', 'low_marks', 'Low midterm score, missed two labs', 'high', 'open');
    const k2 = kase(s3, f1, 'IS 230 Databases', '12/30', 'low_marks', 'Marks dropped sharply since week 5', 'normal', 'scheduled');
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    tomorrow.setHours(10, 0, 0, 0);
    db.prepare("INSERT INTO appointments (case_id, faculty_id, scheduled_at, mode, location) VALUES (?, ?, ?, 'in_person', 'Office 2-115')")
      .run(k2, f1, tomorrow.toISOString());
  });
  console.log(`Demo data added. Demo accounts use the password in DEMO_PASSWORD (src/seed.js).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) seedDemo();
