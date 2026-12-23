// Local tests for Subjects + Classes sections like the student UI:
// subject create without Credit Hours, class/teacher assignment, grade
// levels Mont 1 … Class 8, class incharge, details data, delete guards.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-subjects-classes';
process.env.DATABASE_URL = 'postgres://test:test@localhost/test';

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

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (subject/class section columns)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE)`, [hash]);
  const teacher = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Ayesha Khan','ayesha@example.com','03001234567','Mathematics','active') RETURNING teacher_id`)).rows[0];
  const teacher2 = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Bilal Ahmed','bilal@example.com','03007654321','Science','active') RETURNING teacher_id`)).rows[0];
  await db.query(
    `INSERT INTO academic_year (year_name, is_current, status) VALUES ('2026-2027', TRUE, 'Active')`);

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

  // ---- Classes: grade levels Mont 1 … Class 8 + incharge ----
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({
      class_name: 'Mont 2', grade_level: 'Mont 2', section: 'A', capacity: 25,
      academic_year: '2026-2027', room_number: 'Room 3', status: 'active',
      class_teacher_id: teacher.teacher_id, notes: 'Morning shift',
    }),
  });
  check('create class Mont 2 with incharge', r.status === 201 && r.body.data.class_teacher === 'Ayesha Khan'
    && r.body.data.class_teacher_id === teacher.teacher_id, JSON.stringify(r.body));
  const mont2 = r.body.data;

  // UI no longer sends academic_year/room_number/status — editing without
  // them must preserve the stored values, not wipe them.
  r = await call(`/api/classes/${mont2.class_id}`, {
    ...auth, method: 'PUT',
    body: JSON.stringify({ class_name: 'Mont 2', grade_level: 'Mont 2', section: 'A', capacity: 25, class_teacher_id: teacher.teacher_id }),
  });
  check('class edit without year/room/status preserves them', r.status === 200
    && r.body.data.academic_year === '2026-2027' && r.body.data.room_number === 'Room 3'
    && String(r.body.data.status).toLowerCase() === 'active', JSON.stringify(r.body));

  for (const grade of ['Mont 1', 'Nursery', 'Prep', 'Class 1', 'Class 8']) {
    r = await call('/api/classes', {
      ...auth, method: 'POST',
      body: JSON.stringify({ class_name: grade + ' A', grade_level: grade }),
    });
    check(`grade accepted: ${grade}`, r.status === 201, JSON.stringify(r.body));
  }
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_name: 'Class 9 A', grade_level: 'Class 9' }),
  });
  check('grade Class 9 rejected (till Class 8)', r.status === 400, JSON.stringify(r.body));
  r = await call('/api/classes', {
    ...auth, method: 'POST', body: JSON.stringify({ grade_level: 'Class 1' }),
  });
  check('class name required', r.status === 400);
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_name: 'Mont 2', grade_level: 'Mont 2' }),
  });
  check('duplicate class name rejected', r.status === 400);
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_name: 'Class 2 A', grade_level: 'Class 2', class_teacher_id: 99999 }),
  });
  check('unknown incharge teacher rejected', r.status === 400);

  // Legacy grade class (created before Mont–Class 8 rule) stays editable.
  const legacy = (await db.query(
    `INSERT INTO classes (class_name, grade_level, section, capacity) VALUES ('10','10','A',30) RETURNING class_id`)).rows[0];
  r = await call(`/api/classes/${legacy.class_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ capacity: 28 }),
  });
  check('legacy grade class edit keeps grade', r.status === 200 && String(r.body.data.grade_level) === '10'
    && r.body.data.capacity === 28, JSON.stringify(r.body));

  // Assign incharge quick action (PUT teacher only).
  r = await call(`/api/classes/${mont2.class_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ class_teacher_id: teacher2.teacher_id }),
  });
  check('assign incharge updates teacher', r.status === 200 && r.body.data.class_teacher === 'Bilal Ahmed');
  r = await call(`/api/classes/${mont2.class_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ class_teacher_id: teacher.teacher_id }),
  });
  check('reassign incharge back', r.status === 200 && r.body.data.class_teacher === 'Ayesha Khan');

  // ---- Subjects: no Credit Hours, assignment persists ----
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({
      subject_name: 'Mathematics', subject_code: 'MATH-101', type: 'Core',
      description: 'Numbers and shapes', status: 'active',
      class_id: mont2.class_id, teacher_id: teacher.teacher_id, notes: 'Workbook based',
    }),
  });
  check('create subject without credit hours', r.status === 201 && r.body.data.credit_hours === 0
    && r.body.data.class_name === 'Mont 2' && r.body.data.teacher_name === 'Ayesha Khan',
    JSON.stringify(r.body));
  const math = r.body.data;

  // UI no longer sends type/status — defaults Core/active apply, and an
  // edit without them preserves the stored values.
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Science', subject_code: 'SCI-1', class_id: mont2.class_id, teacher_id: teacher.teacher_id }),
  });
  check('create subject without type/status defaults Core/active', r.status === 201
    && r.body.data.type === 'Core' && String(r.body.data.status).toLowerCase() === 'active',
    JSON.stringify(r.body));
  const science = r.body.data;
  r = await call(`/api/subjects/${science.subject_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ subject_name: 'Science', subject_code: 'SCI-1', description: 'Updated' }),
  });
  check('subject edit without type/status preserves them', r.status === 200
    && r.body.data.type === 'Core' && String(r.body.data.status).toLowerCase() === 'active',
    JSON.stringify(r.body));

  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Maths Again', subject_code: 'math-101' }),
  });
  check('duplicate subject code rejected', r.status === 400);
  r = await call('/api/subjects', {
    ...auth, method: 'POST', body: JSON.stringify({ subject_code: 'ENG-1' }),
  });
  check('subject name required', r.status === 400);
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Art', subject_code: 'ART-1', type: 'Fun' }),
  });
  check('invalid subject type rejected', r.status === 400);
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Art', subject_code: 'ART-1', type: 'Elective', teacher_id: 99999 }),
  });
  check('unknown subject teacher rejected', r.status === 400);

  r = await call('/api/subjects?limit=100', auth);
  check('subject list carries class/teacher names', r.status === 200
    && r.body.data.some((s) => s.subject_id === math.subject_id && s.teacher_name === 'Ayesha Khan'));
  r = await call(`/api/subjects/${math.subject_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ teacher_id: teacher2.teacher_id, status: 'inactive' }),
  });
  check('subject edit reassigns teacher + status', r.status === 200
    && r.body.data.teacher_name === 'Bilal Ahmed' && r.body.data.status === 'inactive');
  r = await call(`/api/subjects/${math.subject_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ teacher_id: teacher.teacher_id, status: 'active' }),
  });
  check('subject edit restores teacher/status', r.status === 200 && r.body.data.status === 'active');

  r = await call(`/api/subjects/${science.subject_id}`, { ...auth, method: 'DELETE' });
  check('delete minimal subject', r.status === 200);

  // ---- Class details data: counts, subjects, incharge ----
  await db.query(
    `INSERT INTO students (name, class, roll_no, parent_name, contact)
     VALUES ('Test Kid','Mont 2','LA-9001','Parent','03000000000')`);
  r = await call(`/api/classes/${mont2.class_id}`, auth);
  check('class details: student count', r.status === 200 && r.body.data.student_count === 1, JSON.stringify(r.body.data));
  check('class details: subjects list', Array.isArray(r.body.data.subjects)
    && r.body.data.subjects.includes('Mathematics') && r.body.data.subject_count === 1);
  check('class details: incharge + room/year', r.body.data.class_teacher === 'Ayesha Khan'
    && r.body.data.room_number === 'Room 3' && r.body.data.academic_year === '2026-2027');

  r = await call('/api/classes?limit=100', auth);
  check('class list carries counts', r.status === 200
    && r.body.data.some((c) => c.class_id === mont2.class_id && c.student_count === 1));

  // Delete guard: class with students cannot be deleted.
  r = await call(`/api/classes/${mont2.class_id}`, { ...auth, method: 'DELETE' });
  check('delete class with students blocked', r.status === 400, JSON.stringify(r.body));

  // Deletes that should work.
  r = await call(`/api/subjects/${math.subject_id}`, { ...auth, method: 'DELETE' });
  check('delete subject', r.status === 200);
  r = await call(`/api/classes/${legacy.class_id}`, { ...auth, method: 'DELETE' });
  check('delete empty class', r.status === 200);

  server.close();
  console.log(`\nSubjects+Classes tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
