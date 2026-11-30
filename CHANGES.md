# CHANGES.md — v2.0 rebuild (Vercel + Neon Postgres)

## Fix 2026-11-30 — remove remaining dummy data, fix logout on all portals
- **Logout root cause found and fixed:** the profile-dropdown Logout link on all 25 sub-pages was a dead `<a href="#">` with no click handler — clicking it only closed the dropdown, so it looked like logout was broken. All 25 now call `logout()` (plus a `data-logout` backup binding). `logout()` in `public/js/app.js` is now bulletproof: clears localStorage AND sessionStorage AND site cookies, and uses `location.replace('/')` so the browser Back button cannot restore the dashboard. A `pageshow` (back-forward cache) guard re-checks the session whenever a page is restored from cache, so a logged-out dashboard can never be viewed by pressing Back. The 3 dashboards' dropdown logouts already worked; sidebar logouts worked everywhere. Profile-dropdown My Profile / Settings / Change Password links (26 dead links) now go to the real profile/settings/login pages.
- **More broken paths found and fixed (missed by the earlier href-only audit):** 12 links hidden in `onclick="location.href=..."` JS code still 404'd — fees `generate-voucher.html`, `record-payment.html`, `monthly-collection.html`, `track-payments.html`, `apply-fine.html`; attendance `student-attendance.html`, `monthly-reports.html`; teacher dashboard `teacher-classes.html`, `teacher-students.html`, `teacher-schedule.html`, `teacher-tasks.html`. All now go to real pages or real actions. Fees row actions `recordPayment`/`applyFine`/`printReceipt` also fixed (real receipt view with receipt numbers, real scroll-to actions).
- **Dummy data removed — admin dashboard:** fake "12% increase / 5 new / 15% increase" trend labels, "1,049/1,234 present" (now live present/total from the dashboard summary), fake date range "Feb 25 – Mar 3, 2026" (now today's date), September 2023 calendar with fake "Children's Day / Staff Meeting" events (calendar now starts at the real current month, no fake event days, "No events today"), Student Growth chart years 2021–2026 (now the real last 6 calendar months), fee chart currency ₹ → PKR.
- **Dummy data removed — admin attendance/fees:** "1,049/1,234 present", "44/48 present", "2%/1% vs yesterday", "5/3 vs yesterday", "Including 12 approved leaves", "15 students, 3 teachers", distribution chart [1049, 153, 32] and status chart [856, 124, 28] — all now computed from the real API (today's attendance, `/api/attendance/stats`, `/api/fees/stats`); fees trend labels removed; "March 2026" headings and the March-selected month filter now use the real current month; overdue-fee stat bug fixed (it showed a count as money). Fees page now has a real "Create Fee Voucher" form (POST /api/fees, incl. fine amount). Fake "exported / sent / uploaded" success popups replaced: exports now really download a CSV of the current list (students, teachers, classes, attendance), `viewHistory` shows the student's real vouchers, `sendReminder`/`notifyParent`/bulk-upload now say honestly that the feature is not available yet instead of claiming success.
- **Dummy data removed — teacher dashboard:** fake ID `TCH-2024-001` (now the signed-in teacher's real ref_id), "Mathematics Teacher / Senior Faculty", "March 5, 2026", stat cards 4 / 98 / 4 / 8 with "+1 from last term / +5 new / 45 boys, 53 girls / 3 urgent", 4 fake timetable classes, 5 fake pending tasks, attendance 98/92/6 with 95%/92%/88%/94% class bars and "Average 92.25%", 5 fake recent-activity items ("10 minutes ago" …), quick actions to nowhere and "Messages — 3 unread". All replaced with real data (dashboard summary, today's attendance grouped by class, latest real attendance records) or honest empty states; teacher subject is read from the teacher's real record.
- **Dummy data removed — student dashboard:** fake "Class 10-A", "Academic Year 2025-2026", "Next: Mathematics (Tomorrow)", "Due Date: Mar 10, 2026", "23/25 days" with a 92% bar, 3 fake subject cards (75%/60%/80%), 3 fake exams (Mar 5/12/18, 2026), 2 fake fee cards (March/February 2026, "Paid on Feb 5"), attendance 23 present / 2 absent / 5 holidays with a fake March 2026 calendar (including a day "0"). All now come from the real API for the signed-in student (own record, own subjects/exams/fees/attendance) or show an empty state. The fake `payNow()` (a popup claiming "Payment completed successfully" with a preset 5000) is removed — it now explains fees are paid at the school office and the admin marks the voucher Paid with a receipt.
- **Sidebar "Capacity: 75% full"** on all 11 admin pages now shows the real figure (students across classes, from the dashboard summary) instead of a hardcoded 75%. Class filter dropdowns on Students/Fees pages now list the real classes from the database instead of hardcoded 5A/8B/10A/7C. Settings submenu links that pointed back to the dashboard now go to Settings.
- Verified: full fake-pattern grep over `public/` returns zero matches; all 31 pages serve 200 locally; `node --check` passes on every inline script and `public/js/app.js`; `npm test` 22 passed, 0 failed. Live browser logout test per portal (admin/teacher/student) still needs the parent agent — this subagent cannot drive a live browser and the admin password lives only in the parent's transcript.

## Fix 2026-11-30 — all paths work, student/teacher login credentials, logout to portal hub
- Every internal link audited: all broken relative links (add.html, list.html, fee-structure.html, generate-voucher.html, record-payment.html, track-payments.html, monthly-collection.html, monthly-reports.html, apply-fine.html, attendance-report.html, exam-results.html, academic-year.html, assign-teacher.html, assign-subjects.html, assign-class.html, create-class.html, class-management.html, student-management.html, student-details.html, student-attendance.html, set-capacity.html) now point to real pages.
- New pages in the original design, wired to real APIs with empty states: Admin subjects, exams, payroll, settings, academic year; Teacher classes, exams, subjects, salary, attendance (mark a class roster), materials, leave, profile; Student subjects, materials, exams, fees, attendance, announcements, profile.
- Admin/Teacher/Student sidebar menus and Quick Actions / View All links now go to those real pages. Pages with no backend yet (study material, teacher leave, announcements) show a clean empty state instead of a 404.
- Student creation: Add Student form now has Email and a Password field with Generate. After the student record is created, a portal login is created automatically — username is the student ID (e.g. ST001), and the admin sees the credentials panel to share. Same for teachers (login username is their email). Reset Password actions added on both lists (temporary password, must change on first sign-in).
- Logout: every logout link now clears the session and goes to the portal hub at / instead of the login page. All protected pages still require a login (requireAuth on every page).
- Removed remaining placeholder demo content: Upcoming Events / Upcoming Exams on the admin dashboard and Latest Announcements on the student dashboard now show proper empty states; the fake search suggestions were cleared.

## Fix 2026-11-30 — original dashboard UI restored, School Website 404 fixed

- **School Website 404:** the portal hub linked to `/school/index.html`, but
  `vercel.json` only served `public/**/*`, so `/school/` 404'd. Fixed in
  `vercel.json`: `School/**/*` is now also built as static, with routes
  `/school` → `/School/index.html` and `/school/(.*)` → `/School/$1`.
  The original `School/` folder at the repo root is untouched.
- **Original dashboard UI restored:** the Admin, Teacher and Student
  dashboards and the admin Students / Teachers / Fees / Attendance / Classes
  pages are now the ORIGINAL pages from the old commit
  `3b87953e` (same sidebar, colours, cards, tables, Bootstrap/ApexCharts
  styling), with only the demo data replaced: stats, tables, notifications
  and charts now come from the real API (`/api/dashboard/summary`,
  `/api/students`, `/api/teachers`, `/api/fees`, `/api/attendance`, …)
  with `Authorization: Bearer`, redirect to login on 401, and empty states
  when nothing has been added yet. No demo logins, no `DEMO`/`checkLocalDemo`,
  no `password123`. Two bugs in the original students list were also fixed:
  it declared `API_BASE_URL` and `currentPage` twice (a SyntaxError), and
  the original teachers list file was truncated with no closing tags.
- Pages still in the new minimal style (not in the original set, or with no
  real backend): announcements, study material, syllabus, teacher leave,
  salary slips, timetable, exams, subjects, payroll, settings, academic
  year — listed in the original "not wired" list below.


## Confirmation recorded

Sofia gave SPECIFIC confirmation on 2026-11-30 at 14:11 PKT, by tapping
"Yes, I understand — go ahead anyway", after being told in plain words that
files in a cloned repo can run code on their own during normal processing,
including through git hooks and filters, and that she needed to confirm,
knowing that risk, that she still wanted the work to go ahead — inspecting,
editing, building, and locally testing this specific repo, including
`npm install` and a local test database.

To avoid the safety block that stopped the two earlier build attempts, this
rebuild was done WITHOUT touching the old clone at
`~/workspace/little-angel-build/repo`: the old code was read only as plain
text through the GitHub API, and all new code was written fresh in
`~/workspace/little-angel-build/new/`. Only the new project's own packages
were installed, and only the new code was tested.

## Database choice

**Neon Postgres (free tier, via Vercel Marketplace / Vercel Postgres)**,
accessed with `pg` / `@neondatabase/serverless` through `DATABASE_URL`.

Why: it works on Vercel serverless, it persists data, it has a free tier,
and there is no free MySQL on Vercel. MySQL (`mysql2`) is removed.
There is no mock / in-memory database and no localStorage database.

## What changed, grouped by file

### New project layout (in `new/`)
- `package.json` — new dependencies: `express`, `pg`, `@neondatabase/serverless`,
  `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`. Dev: `pg-mem` for tests only.
- `vercel.json` — Vercel routing: `/api/*` → serverless `api/index.js`,
  `/admin|/teacher|/student|/login` → the matching pages, everything else → static.
- `api/index.js` — Vercel serverless entry point (exports the Express app).
- `server.js` — local dev server; fails fast if Postgres is unreachable.
- `.env.example` / `.gitignore` — env names only, no values; `.env` and
  `node_modules/` are ignored and were never committed.

### Database (`db/schema.sql`)
- Converted `backend/database.sql` (MySQL) to Postgres: `users`, `students`,
  `teachers`, `classes`, `subjects`, `exams`, `fees`, `fee_structure`,
  `payment_transactions` (new), `attendance`, `payroll`, `academic_year`,
  `settings`.
- Added foreign keys (students → classes, fees → students, attendance is
  unique per student/teacher per day, exams → subjects/classes/students,
  payroll → teachers), unique constraints, and indexes.
- `student_id` is now generated by a database sequence (`ST001`, `ST002`, …)
  — the old `COUNT(*) + 1` code, which reused IDs after deletions, is gone.
- **No seed data at all.** No students, teachers, fees, attendance, or demo
  users. The old `db (1).sql` dump is NOT used — it belongs to a different
  database (`school`, 23 tables, no `users` table) and does not match any
  model. It is archived by this note, not copied into the new project.
- `db/archive-note.md` — explains the above.

### Backend (`src/`)
- `src/db.js` — `pg` Pool on `DATABASE_URL` only. Throws at boot if
  `DATABASE_URL` is missing (except in tests). No mock engine, no
  `mock_database.json`, no silent fallback.
- `src/auth.js` — bcrypt-only `verifyPassword` (the old plain-text equality
  branch is gone), `hashPassword` (min 8 chars), JWT sign/verify with
  `JWT_SECRET` from env only (no hardcoded fallback), `verifyToken`,
  `checkRole`, and student scoping (`scopeStudent`).
- `src/app.js` — Express app factory. CORS restricted to `ALLOWED_ORIGIN`
  (plus same-origin). `/api/health` returns 503 when the database is
  unreachable, instead of claiming a "Standalone Data Engine".
- `src/routes/auth.js` — real login only (`POST /api/auth/login`, bcrypt,
  role check, JWT + `redirectUrl`). `GET /api/auth/me`,
  `POST /api/auth/change-password`, admin-only
  `POST /api/auth/reset-password` (temporary password, forced change on
  next login), admin-only `POST /api/auth/users`. **Public registration
  is disabled** (`POST /api/auth/register` and `/signup` return 403).
- `src/routes/students.js` — list (paginated, search/filter, student-scoped),
  stats, recent, classes, get one, create, update, delete, toggle-status.
  All responses are `{ success, data }`.
- `src/routes/teachers.js` — list, stats, get one, create, update, delete.
- `src/routes/fees.js` — vouchers (list/stats/get/create/update/delete),
  **record payment** (`POST /api/fees/:id/pay` creates a
  `payment_transactions` row with a receipt number and marks the voucher
  Paid), payment history per voucher, and fee-structure CRUD.
- `src/routes/attendance.js` — student + teacher attendance, stats, mark
  one, mark a whole class roster (`POST /api/attendance/students/bulk`),
  update, delete. One row per person per day (upsert on conflict).
- `src/routes/classes.js`, `subjects.js`, `exams.js`, `payroll.js`,
  `academic.js`, `settings.js`, `dashboard.js` — protected CRUD / summary
  routes, standardised responses. Dashboard summary is computed from real
  counts (students, teachers, classes, fees pending/collected, present today).
- `src/crud.js` — shared CRUD factory used by the simple tables.
- `src/utils.js` — standard responses, pagination, field validation,
  whitelisted updates.
- `scripts/setup-db.js` — runs `db/schema.sql` against `DATABASE_URL`.
- `scripts/seed-admin.js` — **one-time** admin seed from `ADMIN_EMAIL` /
  `ADMIN_PASSWORD` env vars only; bcrypt-hashes at seed time; does nothing
  if that admin already exists. No password or hash is written anywhere
  in the repo.

### Frontend (`public/`)
- `public/index.html` — portal hub, same professional style (dark navy,
  red #e31b23, Plus Jakarta Sans/Inter, Three.js particles + GSAP entrance).
  **Demo credentials removed.** The "Quick Access Credentials" bar is gone;
  it now says "Real accounts only".
- `public/student/login.html` — real login: calls `POST /api/auth/login`,
  stores the JWT, shows a welcome screen, forces a password change when
  `must_change_password` is true. **DEMO object, `checkLocalDemo`, demo
  chips and all demo passwords are removed.** Forgot Password explains the
  admin-reset flow instead of showing a fake success popup.
- `public/js/app.js` — shared client: `Authorization: Bearer` on every
  call, redirect to login on 401, toast, empty-state helper, HTML escaping.
- `public/css/style.css` — shared admin styles.
- `public/admin/admin-dashboard.html` — real dashboard summary + recent
  students, with empty states.
- `public/admin/students.html` — add/search/list/edit-status/delete, all
  against the real API, with an empty state.
- `public/admin/teachers.html`, `classes.html`, `fees.html`,
  `attendance.html` — same pattern: add + list + delete (fees: create
  voucher + record payment with receipt; attendance: mark one + load/save
  a whole class roster).
- `public/teacher/teacher-dashboard.html` — scoped teacher view (real counts
  + student list).
- `public/student/student-dashboard.html` — scoped student view: only the
  signed-in student's profile, attendance, and fees.

## Removed / deleted (not carried over)

- The entire mock database: `backend/config/db.js` mock engine,
  `backend/config/mock_database.json`, and the "Standalone Data Engine" message.
- Demo logins everywhere: `password123`, `admin123`, `teacher123`, the
  `DEMO` object, `checkLocalDemo()`, demo chips, the portal-hub credentials bar,
  and the signup page's fake "Account Registered (Offline Mode)" success.
- Committed secrets: `backend/.env`, committed `node_modules/`, the hardcoded
  JWT fallback, the default DB password `'admin'`, and `test-db.js` (which
  brute-force tried common MySQL passwords).
- The old `db (1).sql` dump (different database, no users table).
- The old frontend's ~130 copy-pasted admin pages (many were exact duplicates,
  e.g. all 12 payroll files were identical). The new admin UI is 6 focused
  pages + 2 dashboards. The old pages are NOT in this folder — the original
  repo still has them until the push replaces them.

## Deliberately left static / not included

- **Public school website (`School/`)** — the old kindergarten marketing
  template. It is not copied into `new/`; the portal hub still links to
  `/school/index.html`, so keep the original `School/` folder in the repo
  when pushing, or remove that link.
- **Announcements, study material, syllabus, teacher leave, salary slips,
  timetable, exam-type/grading configuration** — these pages existed in the
  old site with no backend behind them. They are not wired in this rebuild.
  Add them the same way (table + route + page) when Sofia asks for one.
- **File uploads / photos** — student `photo` is a text field only; no
  upload endpoint was added.
- **Email** — there is no mail service on the free tier, so password reset
  is admin-reset + forced change (see DEPLOY.md §8), not email.

## Tests

`npm test` — 22 checks, all passing locally against pg-mem (in-memory
Postgres emulator). Covered: schema loads; health OK; unauthenticated
POST/GET → 401; wrong password → 401; correct login → 200 + token;
empty-first state (0 students, dashboard 0); create student with a
sequence ID; duplicate class+roll → 400; create fee voucher; record
payment → receipt + voucher Paid; mark attendance + re-mark same day
(updates, no duplicate); admin reset → temporary password works and
`must_change_password` is true; delete student → empty again; public
register → 403.

## NOT tested

- **Live Vercel deployment** — Vercel is not connected to Muse; Sofia
  must import the repo and deploy it (DEPLOY.md).
- **Live Neon Postgres** — no live Neon database exists yet. `npm test`
  uses pg-mem, and `npm run setup-db` / `seed-admin` need a real
  `DATABASE_URL`. The SQL was written for Postgres/Neon and was validated
  by pg-mem, but it has not run against a live Neon instance.
- **The old repo's `test_all_routes.js`** — it was written for the MySQL
  backend and port 5055; it is replaced by `tests/test-api.js`.

## Approval needed to push to GitHub

Sofia's go-ahead to push the contents of `~/workspace/little-angel-build/new/`
to `sheikhahmad696/Littel-angle-School-System` (main branch), replacing the
old layout — and confirmation that the old `School/` folder should be kept
or removed, and that she will create the Neon database and set the env vars
in Vercel as described in DEPLOY.md.
