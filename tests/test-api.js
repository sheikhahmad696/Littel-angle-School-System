// Local API tests — run with `npm test`.
// Uses pg-mem (an in-memory Postgres emulator) so the tests do NOT need a
// live Neon database or a local Postgres server. The production code is
// unchanged: it talks to the pool in src/db.js, which the tests swap for
// the pg-mem pool. Live Vercel / live Neon are NOT tested here — see DEPLOY.md.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-local-tests-only-do-not-use-in-production';
process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test';

const fs = require('fs');
const path = require('path');
const { newDb, DataType } = require('pg-mem');
const bcrypt = require('bcryptjs');

const db = require('../src/db');
const mem = newDb();
// pg-mem does not implement LPAD natively; real Postgres does. Register it
// here for tests only — the production schema is unchanged.
mem.public.registerFunction({
  name: 'lpad',
  args: [DataType.text, DataType.integer, DataType.text],
  returns: DataType.text,
  implementation: (str, len, pad) => {
    const s = String(str ?? '');
    const p = String(pad ?? ' ');
    if (s.length >= len) return s.slice(0, len);
    return (p.repeat(Math.ceil((len - s.length) / p.length)) + s).slice(-len);
  },
});
const { Pool } = mem.adapters.createPg();
db.setPool(new Pool());

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}

(async () => {
  // 1. Schema loads in pg-mem.
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  try {
    await db.query(schema);
    check('schema loads', true);
  } catch (e) {
    check('schema loads', false, e.message);
  }

  // 2. Seed one test admin directly (test-only password, NOT Sofia's admin).
  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE)`, [hash]);

  const { createApp } = require('../src/app');
  const app = createApp();
  const server = app.listen(0);
  await new Promise((r) => server.on('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, opts = {}) => {
    const { headers: optHeaders, ...rest } = opts;
    const res = await fetch(base + p, { ...rest, headers: { 'Content-Type': 'application/json', ...(optHeaders || {}) } });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  // 3. Health (with the test pool connected) is OK.
  let r = await call('/api/health');
  check('health is OK', r.status === 200 && r.body.success === true, JSON.stringify(r.body));

  // 4. Unauthenticated access is rejected.
  r = await call('/api/students', { method: 'POST', body: JSON.stringify({ name: 'X' }) });
  check('unauthenticated POST /api/students -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/students');
  check('unauthenticated GET /api/students -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/fees');
  check('unauthenticated GET /api/fees -> 401', r.status === 401, `got ${r.status}`);

  // 5. Wrong password is rejected; correct login works.
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'testadmin', password: 'WrongPass123', role: 'admin' }) });
  check('wrong password -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'testadmin@example.com', password: 'TestPass123', role: 'admin' }) });
  check('correct login -> 200 + token', r.status === 200 && !!r.body.token, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const token = r.body.token;
  const auth = { headers: { Authorization: `Bearer ${token}` } };

  // 6. Empty at first: no students, no fees, no attendance.
  r = await call('/api/students', auth);
  check('students list starts empty', r.status === 200 && Array.isArray(r.body.data) && r.body.data.length === 0, JSON.stringify(r.body).slice(0, 200));
  r = await call('/api/dashboard/summary', auth);
  check('dashboard summary starts at 0', r.status === 200 && r.body.data.students === 0, JSON.stringify(r.body));

  // 7. Create a student (sequence-based ID, no COUNT+1).
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({ name: 'Test Student', class: '5A', roll_no: '1', parent_name: 'Test Parent', contact: '03000000000' }) });
  check('create student -> 201 with ST id', r.status === 201 && r.body.data && /^ST\d+$/.test(r.body.data.student_id), `got ${r.status} ${JSON.stringify(r.body)}`);
  const sid = r.body.data.student_id;

  // 8. Duplicate class+roll is rejected.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({ name: 'Dup', class: '5A', roll_no: '1', parent_name: 'P', contact: '03000000001' }) });
  check('duplicate roll in class -> 400', r.status === 400, `got ${r.status}`);

  // 9. Fee voucher + real payment (receipt + status Paid).
  r = await call('/api/fees', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sid, student_name: 'Test Student', class_name: '5A', month: 'November', year: 2026, amount: 5000 }) });
  check('create fee voucher -> 201', r.status === 201 && r.body.data, `got ${r.status} ${JSON.stringify(r.body)}`);
  const feeId = r.body.data.fee_id;
  r = await call(`/api/fees/${feeId}/pay`, { ...auth, method: 'POST', body: JSON.stringify({ amount: 5000, payment_method: 'Cash' }) });
  check('record payment -> 201 with receipt', r.status === 201 && r.body.data && r.body.data.receipt_no, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call(`/api/fees/${feeId}`, auth);
  check('voucher is Paid after payment', r.status === 200 && r.body.data.status === 'Paid', JSON.stringify(r.body.data));

  // 10. Attendance: mark, then re-mark same day updates (unique per day).
  r = await call('/api/attendance/students', { ...auth, method: 'POST', body: JSON.stringify({ ref_id: sid, name: 'Test Student', class_name: '5A', date: '2026-11-30', status: 'present' }) });
  check('mark attendance -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call('/api/attendance/students', { ...auth, method: 'POST', body: JSON.stringify({ ref_id: sid, name: 'Test Student', class_name: '5A', date: '2026-11-30', status: 'late' }) });
  check('re-mark same day updates, no duplicate', r.status === 201, `got ${r.status}`);
  r = await call('/api/attendance/students?date=2026-11-30', auth);
  check('one attendance row for that day', r.status === 200 && r.body.data.length === 1 && r.body.data[0].status === 'late', JSON.stringify(r.body.data));

  // 11. Change password + admin reset flow (admin sets temp, must-change flag).
  r = await call('/api/auth/reset-password', { ...auth, method: 'POST', body: JSON.stringify({ email: 'testadmin@example.com', temporaryPassword: 'TempPass123' }) });
  check('admin reset password -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'testadmin', password: 'TempPass123', role: 'admin' }) });
  check('login with temporary password works + must_change_password', r.status === 200 && r.body.user.must_change_password === true, `got ${r.status}`);

  // 12. Delete the student again (cleanup / delete cycle).
  r = await call(`/api/students/${sid}`, { ...auth, method: 'DELETE' });
  check('delete student -> 200', r.status === 200, `got ${r.status}`);
  r = await call('/api/students', auth);
  check('students list is empty again', r.status === 200 && r.body.data.length === 0, JSON.stringify(r.body.data));

  // 13. Events: unauthenticated access is rejected, then create/list/delete.
  r = await call('/api/events');
  check('unauthenticated GET /api/events -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/events', { method: 'POST', body: JSON.stringify({ title: 'X', event_date: '2026-12-10' }) });
  check('unauthenticated POST /api/events -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/events', auth);
  check('events list starts empty', r.status === 200 && Array.isArray(r.body.data) && r.body.data.length === 0, JSON.stringify(r.body).slice(0, 200));
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ title: 'Annual Day', description: 'School annual day', event_date: '2026-12-10', event_time: '10:00', location: 'Main Hall' }) });
  check('create event -> 201', r.status === 201 && r.body.data && r.body.data.event_id, `got ${r.status} ${JSON.stringify(r.body)}`);
  const eventId = r.body.data && r.body.data.event_id;
  r = await call('/api/events', auth);
  check('events list has the new event', r.status === 200 && r.body.data.length === 1 && r.body.data[0].title === 'Annual Day', JSON.stringify(r.body.data));
  r = await call(`/api/events/${eventId}`, { ...auth, method: 'DELETE' });
  check('delete event -> 200', r.status === 200, `got ${r.status}`);
  r = await call('/api/events', auth);
  check('events list is empty again', r.status === 200 && r.body.data.length === 0, JSON.stringify(r.body.data));

  // 14. Public registration is disabled.
  r = await call('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'x', email: 'x@example.com', password: 'TestPass123' }) });
  check('public register -> 403', r.status === 403, `got ${r.status}`);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed) process.exit(1);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
