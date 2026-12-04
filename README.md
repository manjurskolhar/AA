# Academic Counselling App

A mobile app for **Android and iOS** (Expo / React Native) with a Node.js + SQLite server.
Faculty follow up with students who need help (for example low marks): they upload their student list from Excel,
raise a concern, call the student, book a counselling appointment, and record the outcome.

## Users and what they see

| Role | Belongs to | Can do |
|---|---|---|
| **Administrator** | whole university | Set up colleges and programs, create assistant admins and faculty, see every student, concern and appointment, change a student's advisor |
| **Assistant Administrator** | one program in one college | See the students, concerns and appointments in their program; add faculty in their college; change a student's advisor |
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
**No advisor** until their advisor uploads them, so administrators can spot them in the status reports.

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

- **Administrator:** Home shows status by college. Tap a college to see each program in it, then a program to see each advisor.
- **Assistant administrator:** Home shows status for each faculty advisor in their program.
- Each card shows students, concerns, **To call** (waiting), **Booked** (appointment set), **Solved**, a percent-solved bar,
  and how many concerns have waited more than 7 days with no action. Tap an advisor to open their concerns.
- Also under **Manage > Status**.

### Excel format

First sheet, header row with at least `Student ID` and `Name`; also `Program` (code or name, must be a program in the faculty member's college),
and optionally `Email`, `Phone`, `Level`. Common alternatives are recognised (`Student No`, `Full Name`, `Programme`, `Mobile`, ...).
`.xlsx` and `.csv` are accepted. Re-uploading updates existing students instead of duplicating them;
a student already assigned to another faculty member is reported, not moved.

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

- The first administrator is created on first start: `admin@university.edu`, password from `ADMIN_PASSWORD`
  (default in `server/src/seed.js`). **Change it after signing in.**
- `npm run seed` adds demo accounts (assistant admins and faculty listed in `server/src/seed.js`, password `DEMO_PASSWORD` there).

## Going to production

- Host the server somewhere with **HTTPS** and set `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PORT`, `DATA_DIR`.
  Back up `DATA_DIR/counselling.db`.
- Build store apps with EAS: `npm i -g eas-cli && eas build -p android` / `eas build -p ios`
  (iOS builds need an Apple Developer account), with `EXPO_PUBLIC_API_URL` pointing at the hosted server.

## Project layout

```
server/src/index.js     API routes (auth, colleges, programs, users, students, upload, concerns, appointments, dashboard)
server/src/db.js        SQLite schema
server/src/auth.js      JWT sign-in and per-role data scoping
server/src/excel.js     Excel/CSV parsing and template
server/src/seed.js      first admin + demo data
mobile/App.tsx          navigation (tabs per role)
mobile/src/screens/     Login, Home, Students (+ upload), Cases (concerns), Appointments, Admin
mobile/src/api.ts       API client and types
```
