import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = process.env.DATA_DIR || path.join(here, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
// Student data lives here: readable by the server's own OS account only (no effect on Windows ACLs).
try { fs.chmodSync(dataDir, 0o700); } catch {}

export const db = new DatabaseSync(path.join(dataDir, 'counselling.db'));
for (const f of ['counselling.db', 'counselling.db-wal', 'counselling.db-shm']) {
  try { fs.chmodSync(path.join(dataDir, f), 0o600); } catch {}
}
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS colleges (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS programs (
  id INTEGER PRIMARY KEY,
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (college_id, code)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'chairman', 'assistant', 'faculty')),
  college_id INTEGER REFERENCES colleges(id) ON DELETE SET NULL,
  program_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY,
  student_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  level TEXT,
  program_id INTEGER NOT NULL REFERENCES programs(id),
  faculty_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A concern raised about a student (e.g. low marks) that needs counselling.
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  raised_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  course TEXT,
  marks TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  reason TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scheduled', 'resolved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Calls / attempts to reach the student.
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('reached', 'no_answer', 'left_message', 'wrong_number')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  faculty_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person', 'phone', 'online')),
  location TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
  outcome TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A course (section) a faculty member teaches, and the students enrolled in it.
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (teacher_id, code, section)
);

CREATE TABLE IF NOT EXISTS enrollments (
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  PRIMARY KEY (course_id, student_id)
);

-- Who did what, for accountability over student records.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER,
  user_name TEXT,
  role TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

CREATE INDEX IF NOT EXISTS idx_students_faculty ON students(faculty_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_students_program ON students(program_id);
CREATE INDEX IF NOT EXISTS idx_cases_student ON cases(student_id);
CREATE INDEX IF NOT EXISTS idx_appts_case ON appointments(case_id);
CREATE INDEX IF NOT EXISTS idx_appts_time ON appointments(scheduled_at);
`);

// Migrations for databases created before a column existed.
const caseCols = db.prepare('PRAGMA table_info(cases)').all().map((c) => c.name);
if (!caseCols.includes('category')) db.exec("ALTER TABLE cases ADD COLUMN category TEXT NOT NULL DEFAULT 'other'");
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userCols.includes('must_change_password')) db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
// Bumped on password change/reset/deactivation so existing sign-ins stop working.
// Faculty who registered themselves wait (inactive) until their college chairman or assistant chairman approves them.
if (!userCols.includes('pending')) db.exec('ALTER TABLE users ADD COLUMN pending INTEGER NOT NULL DEFAULT 0');
// Set when someone asks for a password reset from the sign-in page; cleared by a reset or a successful sign-in.
if (!userCols.includes('reset_requested_at')) db.exec('ALTER TABLE users ADD COLUMN reset_requested_at TEXT');
if (!userCols.includes('token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
// Other names a program goes by in university lists ("Health Informatics" for HIMT), comma-separated.
const programCols = db.prepare('PRAGMA table_info(programs)').all().map((c) => c.name);
if (!programCols.includes('aliases')) db.exec('ALTER TABLE programs ADD COLUMN aliases TEXT');
const studentCols = db.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
// Extra details from the university's student lists, stored as text exactly as exported.
for (const col of ['campus', 'major', 'department', 'earned_hours', 'gpa', 'academic_status']) {
  if (!studentCols.includes(col)) db.exec(`ALTER TABLE students ADD COLUMN ${col} TEXT`);
}
if (!caseCols.includes('course_id')) db.exec('ALTER TABLE cases ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL');

// Every faculty member belongs to a program. Faculty added before that rule get the program of their advisees
// when all of those are in one program of the faculty member's college; the rest are set by their chairman.
db.exec(`UPDATE users SET program_id = (
           SELECT MIN(s.program_id) FROM students s JOIN programs p ON p.id = s.program_id
            WHERE s.faculty_id = users.id AND p.college_id IS users.college_id
           HAVING COUNT(DISTINCT s.program_id) = 1
              AND COUNT(*) = (SELECT COUNT(*) FROM students s2 WHERE s2.faculty_id = users.id))
          WHERE role = 'faculty' AND program_id IS NULL`);

// College chairmen: databases created before the role existed only allow admin, assistant and faculty in users.role.
// SQLite cannot change a CHECK constraint, so the table is copied into one that allows 'chairman'.
const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get().sql;
if (!usersSql.includes("'chairman'")) {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name).join(', ');
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE users_new (${usersSql.slice(usersSql.indexOf('(') + 1, usersSql.lastIndexOf(')'))
      .replace("role IN ('admin', 'assistant', 'faculty')", "role IN ('admin', 'chairman', 'assistant', 'faculty')")})`);
    db.exec(`INSERT INTO users_new (${cols}) SELECT ${cols} FROM users`);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) throw new Error(`users migration broke ${broken.length} references`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
