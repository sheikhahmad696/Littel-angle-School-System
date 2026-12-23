// Local tests: Create Fee Voucher modal backend (preview, manual tuition +
// arrears voucher, duplicate blocked, stats) and /api/reports/charts
// aggregates feeding every graph (empty DB -> zeros, seeded -> real sums,
// student role -> own records only).
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-fees-reports';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@localhost/test';

const fs = require('fs');
const path = require('path');
const { newDb, DataType } = require('pg-mem');
const bcrypt = require('bcryptjs');

const db = require('../src/db');
const mem = newDb();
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

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (fees.notes column)', true);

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
  let r = await call('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ username: 'testadmin', password: 'TestPass123', role: 'admin' }),
  });
  const auth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('admin login', r.status === 200 && !!r.body.token);

  // ---- Empty DB: charts return zeros/empty, never 500 ----
  r = await call('/api/reports/charts', auth);
  check('empty charts 200', r.status === 200, JSON.stringify(r.body));
  check('empty fee monthly zeros', Array.isArray(r.body.data.fee_collection_monthly)
    && r.body.data.fee_collection_monthly.length === 6
    && r.body.data.fee_collection_monthly.every((v) => v === 0));
  check('empty attendance weekly zeros', r.body.data.attendance_weekly.students_present.every((v) => v === 0));
  check('empty exams/payroll/students-by-class', r.body.data.exams_by_subject.length === 0
    && r.body.data.payroll_monthly.paid.every((v) => v === 0)
    && r.body.data.students_by_class.length === 0);
  r = await call('/api/reports/charts');
  check('unauthenticated charts -> 401', r.status === 401, `got ${r.status}`);

  // ---- Seed real records ----
  const now = new Date();
  const curMonth = MONTHS[now.getMonth()];
  const curYear = now.getFullYear();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonth = MONTHS[prev.getMonth()];
  const prevYear = prev.getFullYear();

  const student = (await db.query(
    `INSERT INTO students (name, class, roll_no, parent_name, contact, status, admission_date)
     VALUES ('Ali Raza','Mont 2','LA-0001','Parent','03001234567','active',$1) RETURNING student_id`,
    [iso(now)])).rows[0];
  const sid = student.student_id;
  const teacher = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Ayesha Khan','ayesha@example.com','03001234567','General','active') RETURNING teacher_id`)).rows[0];
  await db.query(
    `INSERT INTO classes (class_name, grade_level, section, capacity, class_teacher_id)
     VALUES ('Mont 2','Mont 2','A',30,$1)`, [teacher.teacher_id]);
  await db.query(
    `INSERT INTO subjects (subject_name, subject_code, class_name, teacher_id)
     VALUES ('Mathematics','MTH','Mont 2',$1)`, [teacher.teacher_id]);

  // Fee setup tuition 5000.
  r = await call('/api/fees/setup', {
    ...auth, method: 'POST', body: JSON.stringify({ student_id: sid, tuition_fee: 5000 }),
  });
  check('fee setup saved', r.status === 201, JSON.stringify(r.body));

  // Previous month voucher via manual create (tuition only), leave unpaid.
  r = await call('/api/fees', {
    ...auth, method: 'POST',
    body: JSON.stringify({ student_id: sid, month: prevMonth, year: prevYear, tuition_fee: 5000 }),
  });
  check('manual voucher created with challan no', r.status === 201
    && /^FV-\d{2}-\d{2}-\d{4}$/.test(r.body.data.challan_no || '')
    && Number(r.body.data.total_amount) === 5000
    && Number(r.body.data.arrears) === 0, JSON.stringify(r.body));
  const prevFee = r.body.data;

  // Duplicate same student+month blocked with clear message.
  r = await call('/api/fees', {
    ...auth, method: 'POST',
    body: JSON.stringify({ student_id: sid, month: prevMonth, year: prevYear, tuition_fee: 5000 }),
  });
  check('duplicate voucher blocked', r.status === 400
    && /already exists/.test(r.body.message || ''), JSON.stringify(r.body));

  // Preview current month: tuition auto-filled, arrears = unpaid prev tuition.
  r = await call(`/api/fees/preview?student_id=${sid}&month=${curMonth}&year=${curYear}`, auth);
  check('preview tuition + arrears + due 10th', r.status === 200
    && Number(r.body.data.tuition_fee) === 5000
    && Number(r.body.data.arrears) === 5000
    && r.body.data.due_date === `${curYear}-${String(now.getMonth() + 1).padStart(2, '0')}-10`
    && r.body.data.existing === null, JSON.stringify(r.body));

  // Create current month voucher: total = tuition + arrears.
  r = await call('/api/fees', {
    ...auth, method: 'POST',
    body: JSON.stringify({
      student_id: sid, month: curMonth, year: curYear,
      tuition_fee: 5000, arrears: 5000, notes: 'Modal test',
    }),
  });
  check('current voucher total tuition+arrears, notes saved', r.status === 201
    && Number(r.body.data.total_amount) === 10000
    && r.body.data.notes === 'Modal test', JSON.stringify(r.body));
  const curFee = r.body.data;

  // Pay current voucher.
  r = await call(`/api/fees/${curFee.fee_id}/pay`, {
    ...auth, method: 'POST', body: JSON.stringify({ amount: 10000, payment_method: 'Cash' }),
  });
  check('pay voucher', r.status === 201, JSON.stringify(r.body));

  // Stats: collected 10000, overdue = prev month voucher (due 10th last month).
  r = await call('/api/fees/stats', auth);
  check('stats collected/overdue', r.status === 200
    && Number(r.body.data.collected) === 10000
    && r.body.data.overdue_count === 1
    && Number(r.body.data.overdue_amount) === 5000
    && r.body.data.total_vouchers === 2, JSON.stringify(r.body));

  // List filters: status Overdue returns only prev; search finds student.
  r = await call('/api/fees?status=Overdue', auth);
  check('list filter Overdue', r.status === 200 && r.body.data.length === 1
    && r.body.data[0].fee_id === prevFee.fee_id
    && r.body.data[0].status === 'Overdue'
    && r.body.data[0].student_roll_no === 'LA-0001', JSON.stringify(r.body));
  r = await call('/api/fees?search=Ali', auth);
  check('list search student', r.status === 200 && r.body.data.length === 2);
  r = await call(`/api/fees?month=${curMonth}&status=Paid`, auth);
  check('list filter month+Paid', r.status === 200 && r.body.data.length === 1);

  // Attendance today + yesterday, exam marks, payroll current month.
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  await db.query(
    `INSERT INTO attendance (type, ref_id, name, class_name, date, status) VALUES
     ('student',$1,'Ali Raza','Mont 2',$2,'present'),
     ('student',$1,'Ali Raza','Mont 2',$3,'absent'),
     ('teacher',$4,'Ayesha Khan',NULL,$2,'present')`,
    [sid, iso(now), iso(yesterday), String(teacher.teacher_id)]);
  await db.query(
    `INSERT INTO exams (exam_name, class_name, subject_name, student_id, student_name, marks_obtained, total_marks, exam_date, status)
     VALUES ('Monthly Test','Mont 2','Mathematics',$1,'Ali Raza',80,100,$2,'Completed')`,
    [sid, iso(now)]);
  await db.query(
    `INSERT INTO payroll (teacher_id, teacher_name, month, year, basic_salary, net_salary, payment_status)
     VALUES ($1,'Ayesha Khan',$2,$3,60000,60000,'Paid')`,
    [teacher.teacher_id, curMonth, curYear]);

  r = await call('/api/reports/charts', auth);
  const d = r.body.data;
  check('charts fee collection current month = 10000',
    d.fee_collection_monthly[5] === 10000, JSON.stringify(d.fee_collection_monthly));
  check('charts fee status paid/overdue counts',
    d.fee_status.Paid.count === 1 && d.fee_status.Overdue.count === 1);
  check('charts attendance weekly today students+teachers present',
    d.attendance_weekly.students_present[6] === 1
    && d.attendance_weekly.teachers_present[6] === 1,
    JSON.stringify(d.attendance_weekly));
  check('charts attendance today distribution', d.attendance_today.present === 2);
  check('charts student growth ends at 1', d.student_growth[5] === 1);
  check('charts students by class', d.students_by_class.length === 1
    && d.students_by_class[0].class_name === 'Mont 2'
    && d.students_by_class[0].students === 1);
  check('charts exams by subject avg 80%', d.exams_by_subject.length === 1
    && d.exams_by_subject[0].average_percent === 80);
  check('charts payroll paid current month', d.payroll_monthly.paid[5] === 60000);
  check('charts totals', d.totals.students === 1 && d.totals.fee_collected === 10000
    && d.totals.lecture_slots_empty === 7);

  // Student role: own aggregates only.
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ($1,'ali@example.com',$2,'student','Ali Raza',$1, FALSE)`, [sid, hash]);
  r = await call('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ username: sid, password: 'TestPass123', role: 'student' }),
  });
  const studentAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('student login', r.status === 200 && !!r.body.token, JSON.stringify(r.body));
  r = await call('/api/reports/charts', studentAuth);
  check('student charts scoped (own fees/exams, no school totals)',
    r.status === 200
    && r.body.data.fee_status.Paid.count === 1
    && r.body.data.exams_by_subject.length === 1
    && r.body.data.totals === undefined, JSON.stringify(r.body));

  // Delete voucher endpoint still works.
  r = await call(`/api/fees/${prevFee.fee_id}`, { ...auth, method: 'DELETE' });
  check('delete voucher', r.status === 200, JSON.stringify(r.body));

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
