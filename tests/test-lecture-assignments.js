// Local tests for Assign Classes to Teachers — lecture system:
// 8 lectures per class, Lecture 1 always the Class Incharge, so
// assignments are Lectures 2-8; one per class+lecture; a teacher cannot
// take the same lecture number in two classes.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'lecture-test-secret';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@localhost:5432/test';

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
  check('schema loads (lecture_assignments table)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE)`, [hash]);
  const incharge = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Ayesha Khan','ayesha@example.com','03001234567','General','active') RETURNING teacher_id`)).rows[0];
  const teacher = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Bilal Ahmed','bilal@example.com','03007654321','Science','active') RETURNING teacher_id`)).rows[0];
  const teacher2 = (await db.query(
    `INSERT INTO teachers (name, email, phone, department, status)
     VALUES ('Chen Wei','chen@example.com','03001112223','Mathematics','active') RETURNING teacher_id`)).rows[0];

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

  // Two classes (Mont 2 with incharge, Class 1) + two subjects.
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_name: 'Mont 2', grade_level: 'Mont 2', class_teacher_id: incharge.teacher_id }),
  });
  const mont2 = r.body.data;
  check('create class Mont 2 with incharge', r.status === 201, JSON.stringify(r.body));
  r = await call('/api/classes', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_name: 'Class 1 A', grade_level: 'Class 1' }),
  });
  const class1 = r.body.data;
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Mathematics', subject_code: 'MTH' }),
  });
  const math = r.body.data;
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'Science', subject_code: 'SCI' }),
  });
  const science = r.body.data;
  check('subjects created', !!math.subject_id && !!science.subject_id);

  // ---- Create Lecture 2 ----
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({
      class_id: mont2.class_id, lecture_no: 2, subject_id: math.subject_id,
      teacher_id: teacher.teacher_id, notes: 'Second lecture',
    }),
  });
  check('create Lecture 2 assignment', r.status === 201
    && r.body.data.lecture_no === 2
    && r.body.data.class_name === 'Mont 2'
    && r.body.data.subject_name === 'Mathematics'
    && r.body.data.teacher_name === 'Bilal Ahmed', JSON.stringify(r.body));
  check('joined incharge (Lecture 1 owner)', r.body.data.incharge_name === 'Ayesha Khan');
  const lec2 = r.body.data;

  // ---- Lecture 1 reserved, Lecture 9 out of range ----
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 1, subject_id: math.subject_id, teacher_id: teacher2.teacher_id }),
  });
  check('Lecture 1 rejected (Class Incharge)', r.status === 400
    && /Lecture 1 is reserved for the Class Incharge/.test(r.body.message || ''), JSON.stringify(r.body));
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 9, subject_id: math.subject_id, teacher_id: teacher2.teacher_id }),
  });
  check('Lecture 9 rejected (8 lectures total)', r.status === 400, JSON.stringify(r.body));

  // ---- Duplicate class + lecture ----
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 2, subject_id: science.subject_id, teacher_id: teacher2.teacher_id }),
  });
  check('duplicate class+lecture rejected', r.status === 400
    && /Lecture 2 is already assigned in Mont 2/.test(r.body.message || ''), JSON.stringify(r.body));

  // ---- Teacher same-lecture conflict across classes ----
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: class1.class_id, lecture_no: 2, subject_id: science.subject_id, teacher_id: teacher.teacher_id }),
  });
  check('teacher same-lecture conflict rejected', r.status === 400
    && /already takes Lecture 2 in Mont 2/.test(r.body.message || ''), JSON.stringify(r.body));

  // Same teacher, different lecture in another class: allowed.
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: class1.class_id, lecture_no: 3, subject_id: science.subject_id, teacher_id: teacher.teacher_id }),
  });
  check('same teacher different lecture allowed', r.status === 201, JSON.stringify(r.body));
  const lec3 = r.body.data;

  // Unknown class/subject/teacher rejected.
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: 99999, lecture_no: 4, subject_id: math.subject_id, teacher_id: teacher2.teacher_id }),
  });
  check('unknown class rejected', r.status === 400);
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 4, subject_id: 99999, teacher_id: teacher2.teacher_id }),
  });
  check('unknown subject rejected', r.status === 400);
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 4, subject_id: math.subject_id, teacher_id: 99999 }),
  });
  check('unknown teacher rejected', r.status === 400);

  // ---- Edit: move Lecture 2 -> Lecture 5 (self excluded from uniqueness) ----
  r = await call(`/api/lecture-assignments/${lec2.lecture_assignment_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ lecture_no: 5 }),
  });
  check('edit moves lecture 2 -> 5', r.status === 200 && r.body.data.lecture_no === 5
    && r.body.data.subject_name === 'Mathematics', JSON.stringify(r.body));
  // Edit keeping same lecture (self) must not trip duplicate check.
  r = await call(`/api/lecture-assignments/${lec2.lecture_assignment_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ lecture_no: 5, notes: 'Updated note' }),
  });
  check('edit same lecture keeps assignment', r.status === 200 && r.body.data.notes === 'Updated note');
  // Edit into a taken lecture in same class rejected.
  r = await call(`/api/lecture-assignments/${lec3.lecture_assignment_id}`, {
    ...auth, method: 'PUT',
    body: JSON.stringify({ class_id: mont2.class_id, lecture_no: 5 }),
  });
  check('edit into taken class+lecture rejected', r.status === 400, JSON.stringify(r.body));

  // ---- List joined + filters ----
  r = await call('/api/lecture-assignments?limit=100', auth);
  check('list joined names', r.status === 200 && r.body.data.length === 2
    && r.body.data.every((a) => a.class_name && a.subject_name && a.teacher_name), JSON.stringify(r.body.data));
  r = await call(`/api/lecture-assignments?class_id=${mont2.class_id}`, auth);
  check('list filter by class', r.status === 200 && r.body.data.length === 1
    && r.body.data[0].lecture_no === 5);
  r = await call(`/api/lecture-assignments/${lec2.lecture_assignment_id}`, auth);
  check('details by id', r.status === 200 && r.body.data.incharge_name === 'Ayesha Khan');

  // ---- Regression (2026-12-28): selected subject must be the saved subject ----
  // Live bug: Science (subject_id 4, class_id 1) saved as Computer
  // (subject_id 1) because the modal dropdown used the subject row's
  // class_id as the option value. Subject rows carry class_id/teacher_id,
  // so each dropdown must use its own explicit id field.
  for (const page of ['public/admin/assign-classes.html', 'public/coordinator/assign-classes.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    check(`${page} dropdown uses explicit subject_id`,
      html.includes("subjects: 'subject_id'") && html.includes("classes: 'class_id'")
      && html.includes("teachers: 'teacher_id'")
      && !html.includes('it.class_id || it.teacher_id || it.subject_id'));
  }
  // English subject whose class_id equals Mathematics' subject_id: creating
  // with English must show English everywhere, never Mathematics.
  r = await call('/api/subjects', {
    ...auth, method: 'POST',
    body: JSON.stringify({ subject_name: 'English', subject_code: 'ENG', class_id: mont2.class_id }),
  });
  const english = r.body.data;
  check('english subject carries class_id', r.status === 201
    && english.class_id === mont2.class_id && english.subject_id !== english.class_id,
    JSON.stringify(r.body));
  r = await call('/api/lecture-assignments', {
    ...auth, method: 'POST',
    body: JSON.stringify({
      class_id: mont2.class_id, lecture_no: 4, subject_id: english.subject_id,
      teacher_id: teacher2.teacher_id,
    }),
  });
  check('create with English shows English, not first subject', r.status === 201
    && r.body.data.subject_id === english.subject_id
    && r.body.data.subject_name === 'English', JSON.stringify(r.body));
  const lec4 = r.body.data;
  r = await call('/api/lecture-assignments?search=English', auth);
  check('search/list join shows English', r.status === 200 && r.body.data.length === 1
    && r.body.data[0].subject_name === 'English', JSON.stringify(r.body.data));
  r = await call(`/api/lecture-assignments?subject_id=${english.subject_id}`, auth);
  check('filter by subject_id English', r.status === 200 && r.body.data.length === 1
    && r.body.data[0].lecture_assignment_id === lec4.lecture_assignment_id);
  // Edit changing subject English -> Science is saved and shown.
  r = await call(`/api/lecture-assignments/${lec4.lecture_assignment_id}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ subject_id: science.subject_id }),
  });
  check('edit subject English -> Science', r.status === 200
    && r.body.data.subject_id === science.subject_id
    && r.body.data.subject_name === 'Science', JSON.stringify(r.body));
  r = await call(`/api/lecture-assignments/${lec4.lecture_assignment_id}`, auth);
  check('details after subject edit shows Science', r.status === 200
    && r.body.data.subject_name === 'Science');
  r = await call(`/api/lecture-assignments/${lec4.lecture_assignment_id}`, { ...auth, method: 'DELETE' });
  check('cleanup regression assignment', r.status === 200);

  // ---- Delete ----
  r = await call(`/api/lecture-assignments/${lec3.lecture_assignment_id}`, { ...auth, method: 'DELETE' });
  check('delete assignment', r.status === 200);
  r = await call('/api/lecture-assignments?limit=100', auth);
  check('list after delete', r.status === 200 && r.body.data.length === 1);

  // FK cascade: deleting the subject removes its assignments (no orphans).
  r = await call(`/api/subjects/${math.subject_id}`, { ...auth, method: 'DELETE' });
  check('delete subject', r.status === 200, JSON.stringify(r.body));
  r = await call('/api/lecture-assignments?limit=100', auth);
  check('subject delete cascades assignments', r.status === 200 && r.body.data.length === 0,
    JSON.stringify(r.body.data));

  server.close();
  console.log(`\nLecture assignments tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
