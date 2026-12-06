# Academic Counselling App

A mobile app for **Android and iOS** (Expo / React Native) with a Node.js + SQLite server.
Faculty follow up with students who need help (for example low marks): they upload their student list from Excel,
raise a concern, call the student, book a counselling appointment, and record the outcome.

## Users and what they see

| Role | Belongs to | Can do |
|---|---|---|
| **Academic Advising Unit** (administrator) | whole university | Set up colleges and programs, create each college's chairman, see advising progress for every college, read the activity log. Sees no student records |
| **College Chairperson** (one per college) | one college | See advising progress by program and faculty in their college; add programs, assistant chairmen and faculty in their college. Sees no student records |
| **Assistant Chairperson** (one per program) | one program in one college | See the students, concerns and appointments in their program; add faculty in their college; change a student's advisor |
| **Faculty** | one college | Acts in two ways (below) |

A faculty member is both:

- **Advisor:** uploads the Excel list of the students they advise and counsel (their *advisees*). They receive every concern about an advisee,
  call the student, book the counselling appointment and record the outcome.
- **Course teacher:** adds the courses they teach under **My courses** (code, name, section) and uploads each course's student list
  (Excel with a Student ID column, or add students by ID). Students in a course come from many programs and advisors.
  From the course they tap a student, or **Select** several (e.g. everyone who failed the midterm), pick a reason
  (Low marks, Failed, Absences, Missing work, Behaviour, Other) and send. Each concern goes to that student's own advisor.
  The teacher sees only its status (*Waiting for advisor*, *Counselling booked*, *Counselled*) under **Concerns > I raised**,
  not the student's contact details or the advisor's notes. A student can also be found by ID or name without a course.

A student on a course list who is not in the system yet is added if the sheet has Name and Program columns; they show as
**No advisor** until their advisor uploads them, so assistant chairmen can spot them, and chairmen see them in the status counts.

Students are not app users. Each student belongs to a program and has one advisor.

## Workflow

1. Admin creates colleges and programs (each program has a short **code**, e.g. `CS`), then the assistant admin and faculty accounts.
2. Each advisor opens **Upload my advisees**, downloads the template, fills it in, and uploads it.
   The app first **checks** the file and lists any problem rows, then imports.
3. A course teacher opens one of **My courses**, taps a student (or selects several), picks the reason and adds marks.
4. The advisor sees it under **Concerns > My advisees**, **calls** the student (one tap), logs the call, and **schedules an appointment**.
5. After the session they mark it **Counselled** (with notes), **Student did not come**, or **Cancelled**.
   Counselled without a follow-up marks the concern resolved, and the teacher sees *Counselled*.

### Status reports

- **Chairperson, Academic Advising Unit:** Home shows status by college. Tap a college to see each program in it, then a program to see each advisor.
- **Assistant administrator:** Home shows status for each faculty advisor in their program.
- Each card shows students, concerns, **To call** (waiting), **Booked** (appointment set), **Solved**, a percent-solved bar,
  and how many concerns have waited more than 7 days with no action. Tap an advisor to open their concerns.
- Also under **Manage > Status**.

### Student list files

Upload the university's "Students Information" report as it is. Accepted: Excel (`.xlsx`, and old Excel 97-2003
`.xls`), OpenDocument (`.ods`), web-page exports (`.html`, and `.xls` files that are really web pages), PDF (text PDFs,
not scans), and CSV/TSV (UTF-8 or Windows Arabic). The format is detected from the file's contents, not its name.
Old `.xls` and `.ods` files are read with SheetJS, installed from its official site (cdn.sheetjs.com) because the
copy on npm is outdated and has known security problems.

The header row is found anywhere near the top, so titles above it are fine; repeated headers, totals and page
numbers are skipped. Headings can be English or Arabic (`ID` / `الرقم الجامعي`, `Name` / `الاسم`, `Major` / `التخصص`,
`Mobile` / `الجوال`, `GPA` / `المعدل`, `Earned Hours`, `Status`, `Campus`, `Department`, `Level`, `Email`).
`ID` and `Name` are required. `Major` (or `Program`/`Department`) is matched to the college's programs by name or code;
without one, the assistant's own program or the college's only program is used. GPA, earned hours, status, campus,
major and department are kept on the student record.

Re-uploading updates existing students instead of duplicating them; a student already assigned to another faculty
member is reported, not moved.

## Running it

Needs Node.js 22.13+ (uses the built-in `node:sqlite`).

```bash
cd server
npm install
npm run seed      # optional: demo colleges, programs, accounts and students
npm start         # API on port 4000
```

In a second terminal:

```bash
cd mobile
npm install
npx expo start
```

- **On your phone:** install **Expo Go** (App Store / Play Store), connect to the same Wi-Fi as this computer, scan the QR code.
  The app finds the server automatically on the same machine. If it can't, set `EXPO_PUBLIC_API_URL=http://<computer-ip>:4000`.
- **In a browser:** press `w` in the Expo terminal.
- **Android emulator / iOS simulator:** press `a` / `i`.

### Accounts

- The first administrator account (for the Chairperson of the Academic Advising Unit) is created on first start: `admin@university.edu`, password from `ADMIN_PASSWORD`
  (default in `server/src/seed.js`). The app makes them choose a new password at first sign-in.
- Faculty can register themselves from the sign-in page ("Register as faculty"), choosing their college and program. The account
  stays locked until the college chairman, the program's assistant chairman or the Advising Unit approves it (Manage > Faculty
  registrations; Home shows a banner while any are waiting). Set `REGISTER_EMAIL_DOMAINS=kfu.edu.sa` (comma-separated) to accept
  university email addresses only.
- Forgot password: "Forgot password?" on the sign-in page sends a request to whoever may reset that person's password
  (faculty: their college chairman or program's Assistant Chairperson; Assistant Chairpersons and chairmen: their chairman or
  the Academic Advising Unit). They see it under Manage > Password reset requests and on Home, check it is really the
  person, and set a temporary password. The page answers the same for unknown emails.
- If nobody in the app can reset an account (for example the only Academic Advising Unit account), run on the server
  computer: `npm run reset-password -- admin@university.edu`. It prints a temporary password once; the person must
  choose their own at sign-in. Keep a second Academic Advising Unit account so this is rarely needed.
- `npm run seed` adds demo accounts (assistant admins and faculty listed in `server/src/seed.js`, password `DEMO_PASSWORD` there).

## Tests

```bash
cd server
npm test               # all tests (about 4 seconds)
npm run test:unit      # unit tests: password rules, lockout, rate limits, headers, Excel reading, sign-in tokens, encrypted backups
npm run test:blackbox  # black-box tests: start a real server on a fresh demo database and use only the HTTP API
```

The black-box tests cover sign-in and lockout, forced password changes, what each role may see and change,
advisee and course-list uploads, raising concerns (single and bulk), calls, appointments, solved/open status,
the status reports, and the activity log. They never touch `server/data`.

## Protecting student data

The database holds student names, IDs, phone numbers, emails, marks-related concerns and counselling notes.
Treat it as confidential.

**Built in**

| Protection | What it does |
|---|---|
| Need-to-know access | Admin: whole university. Assistant admin: own program only. Faculty: own advisees only. A course teacher who raised a concern sees its status, not the advisor's notes. |
| Strong passwords | At least 8 characters with letters and numbers; common passwords and the email name are refused. |
| Forced password change | New accounts, reset passwords and the first administrator must choose their own password before anything else works. |
| Lockout | 5 wrong passwords lock the account for 15 minutes; sign-in is also limited to 20 tries a minute per address. |
| Sign out everywhere | Changing or resetting a password, or deactivating an account, ends that person's sign-ins on every device. |
| Activity log | Manage > Activity log (Advising Unit chairman only) shows who signed in, failed to sign in, opened or changed a student, raised or updated a concern, uploaded a list, and from which address. |
| No caching | API responses are sent with `no-store`, plus standard browser security headers. |
| Locked-down files | `server/data` is readable only by the account running the server; deleted records are overwritten in the database file. |
| Encrypted backups | `npm run backup` writes an AES-256-GCM encrypted copy; `npm run restore` decrypts one to a separate file. |
| Secure storage on phones | The sign-in token is kept in the iOS Keychain / Android Keystore (expo-secure-store). |

**Settings** (environment variables for `npm start`)

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | Signing key for sign-ins. If unset, a random one is created in `server/data/.jwt-secret`; keep that file private. |
| `TOKEN_TTL` | How long a sign-in lasts, e.g. `12h` or `7d` (default). |
| `CORS_ORIGINS` | Comma-separated web addresses allowed to use the API from a browser, e.g. `https://counselling.example.edu`. Phones are unaffected. |
| `TRUST_PROXY` | Set to `1` when the server sits behind a tunnel or proxy (ngrok, Cloudflare, nginx) so lockouts and the log use the real client address. |
| `BACKUP_PASSPHRASE` | Passphrase for backups, at least 12 characters. Store it somewhere other than the server. Without it a backup cannot be restored. |
| `BACKUP_DIR`, `BACKUP_KEEP` | Where backups go (default `server/data/backups`) and how many to keep (default 14). |

**What you still need to do on the server computer**

- Turn on full-disk encryption (BitLocker on Windows, FileVault on macOS) so a stolen computer does not expose the database.
- Use a separate Windows account for the server, with a strong password, and keep Windows updated.
- Only expose the server over **HTTPS** (a tunnel such as ngrok or Cloudflare Tunnel gives this for free). Never open port 4000 directly to the internet.
- Run `npm run backup` daily (Windows Task Scheduler) and copy the encrypted backups off the computer.
- Give each staff member their own account, and deactivate accounts when people leave.
- Send temporary passwords privately, not in group chats or email lists.
- Check the Activity log regularly for red entries (wrong passwords, locked accounts, deleted students).

```bash
cd server
BACKUP_PASSPHRASE='a long private phrase' npm run backup
BACKUP_PASSPHRASE='a long private phrase' npm run restore -- data/backups/counselling-<date>.db.enc
```

## Going to production

Step-by-step hosting on your own domain (Linux server, HTTPS, daily backups, phone app builds):
see [deploy/DEPLOY.md](deploy/DEPLOY.md).

On a campus Windows PC instead: build the package with `deploy/windows/make-package.sh`, then follow
[deploy/windows/WINDOWS-SETUP.md](deploy/windows/WINDOWS-SETUP.md).

The server also delivers the web version of the app from the same address.
Build it with `npx expo export -p web` in `mobile/`.

## Project layout

```
server/src/index.js     API routes (auth, colleges, programs, users, students, upload, concerns, appointments, dashboard)
server/src/db.js        SQLite schema
server/src/auth.js      JWT sign-in and per-role data scoping
server/src/excel.js     Excel/CSV parsing and template
server/src/seed.js      first admin + demo data
server/src/security.js  headers, rate limits, lockout, password rules, activity log
server/src/backup.js    encrypted backup; restore.js decrypts one
server/test/            unit/ and blackbox/ tests (node --test)
deploy/                 Caddy (HTTPS), systemd service, daily backup timer, settings template, DEPLOY.md
  windows/               Windows PC: install, start-up task, nightly backup, data import, WINDOWS-SETUP.md
mobile/App.tsx          navigation (tabs per role)
mobile/src/screens/     Login, Home, Students (+ upload), Cases (concerns), Appointments, Admin
mobile/src/api.ts       API client and types
```
