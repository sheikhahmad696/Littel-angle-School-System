# The Little Angel School System — Vercel-ready rebuild (v2.0)

A real, working school management system: Admin, Teacher, and Student portals,
plus a public school website link — backed by a real Postgres database on
Vercel's free tier. **No demo data, no mock database, no demo logins.**

## What it does

- **Real login** — `POST /api/auth/login`, bcrypt passwords, JWT (24h), role
  redirects (admin / teacher / student). Public registration is disabled;
  accounts are created by an admin only.
- **Students** — add, list, search/filter, edit, delete, toggle status.
  Student IDs come from a database sequence (`ST001`, `ST002`, …), never from
  `COUNT(*) + 1`.
- **Teachers** — add, list, edit, delete.
- **Classes, subjects, exams, payroll, academic years, settings** — full CRUD
  through the API.
- **Fees** — fee structure per class/month, fee vouchers per student/month,
  and **real payments**: recording a payment creates a
  `payment_transactions` row with a receipt number and marks the voucher Paid.
- **Attendance** — mark one student, or a whole class roster for a date.
  One record per student per day. Students see only their own attendance.
- **Dashboards** — real counts from the database. When nothing has been
  added yet, the numbers are 0 and the lists show a proper empty state.

## Quick start (local)

```bash
cp .env.example .env        # fill in DATABASE_URL and JWT_SECRET
npm install
npm run setup-db            # creates the tables — intentionally empty
npm run seed-admin          # once, with ADMIN_EMAIL / ADMIN_PASSWORD set
npm start                   # http://localhost:5000
```

## Deploy to Vercel — see DEPLOY.md

Import this repo into Vercel, create the free Neon Postgres database in
Vercel (Storage → Create Database → Neon Postgres), set the environment
variables listed in DEPLOY.md, deploy, then run `seed-admin` once.

## Tests

```bash
npm test
```

Tests run against pg-mem (an in-memory Postgres emulator) — no live database
needed. They cover unauthenticated access (401), wrong-password login (401),
correct login (200 + token), the empty-first state, create-student → fee →
payment → attendance → delete, and the admin password-reset flow.
Live Vercel / live Neon are **not** covered by `npm test`.

## Security

- No committed `.env`, no committed `node_modules/`, no hardcoded secrets.
  `JWT_SECRET` and `DATABASE_URL` have **no defaults** — the server fails
  fast if they are missing.
- Every `/api/*` route except `/api/health` and `/api/auth/login` requires
  a valid JWT, and writes are role-checked.
- Passwords are bcrypt-hashed only. There is no plain-text password check
  and no default password anywhere in the code.

## What is NOT in this rebuild

See CHANGES.md for the full list, including the pages deliberately left
static (announcements, study material, syllabus, leave, salary slips,
timetable) and the old `db (1).sql` dump, which belongs to a different
database and is not used.
