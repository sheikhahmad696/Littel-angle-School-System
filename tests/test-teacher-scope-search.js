// Teacher remaining issues (2026-12-27): global search returns real
// role-scoped results, teacher data is scoped to own classes/subjects/
// students, profile shows real email/department/subject/phone/last_login,
// My Tasks shows description + assigned date, dashboard load is
// deterministic. pg-mem only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-teacher-scope';
process.env.DATABASE_URL = 'postgres://unused:unused@localhost/unused';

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
  check('schema loads', true);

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
  const login = (username, password, role) =>
    call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password, role }) });
  const authOf = async (username, password, role) => {
    const r = await login(username, password, role);
    return { headers: { Authorization: `Bearer ${r.body.token}` } };
  };
  const post = (auth, p, body) => call(p, { ...auth, method: 'POST', body: JSON.stringify(body) });
  const get = (auth, p) => call(p, { ...auth });

  const admin = await authOf('testadmin', 'TestPass123', 'admin');

  const mkTeacher = async (first, email, department, specialization) => {
    const rr = await post(admin, '/api/teachers', {
      first_name: first, last_name: 'Teacher', phone: '03001112223', email,
      emergency_contact_name: 'Brother', emergency_contact: '03004445556',
      department, specialization, portal_password: 'TeachPass123',
    });
    return rr.body.data;
  };
  const teacherA = await mkTeacher('Ayesha', 'ayesha@littelangle.com', 'Science', 'Mathematics');
  const teacherB = await mkTeacher('Bilal', 'bilal@littelangle.com', 'Arts', 'English');
  check('two teachers created', !!(teacherA && teacherB));

  // Classes: Mont 1 incharge A, Class 1 incharge B.
  let r = await post(admin, '/api/classes', {
    class_name: 'Mont 1', grade_level: 'Mont 1', section: 'A',
    class_teacher_id: teacherA.teacher_id,
  });
  const mont1 = r.body.data;
  r = await post(admin, '/api/classes', {
    class_name: 'Class 1', grade_level: 'Class 1', section: 'A',
    class_teacher_id: teacherB.teacher_id,
  });
  const class1 = r.body.data;
  check('two classes created', !!(mont1 && class1), JSON.stringify(r.body).slice(0, 200));

  // Subjects: Maths (A, Mont 1), Computer (B, Mont 1), English (B, Class 1).
  const mkSubject = async (name, code, classId, teacherId) => {
    const rr = await post(admin, '/api/subjects', {
      subject_name: name, subject_code: code, class_id: classId, teacher_id: teacherId,
    });
    return rr.body.data;
  };
  const maths = await mkSubject('Mathematics', 'MTH101', mont1.class_id, teacherA.teacher_id);
  const computer = await mkSubject('Computer', 'CS101', mont1.class_id, teacherB.teacher_id);
  const english = await mkSubject('English', 'ENG101', class1.class_id, teacherB.teacher_id);
  check('three subjects created', !!(maths && computer && english));

  // A takes Lecture 2 Computer in Mont 1 (subject via lecture assignment).
  r = await post(admin, '/api/lecture-assignments', {
    class_id: mont1.class_id, lecture_no: 2,
    subject_id: computer.subject_id, teacher_id: teacherA.teacher_id,
  });
  check('lecture assignment A/Computer created', r.status === 201, `got ${r.status}`);

  // Students: two in Mont 1, one in Class 1.
  const mkStudent = async (name, cls, classId, roll) => {
    const rr = await db.query(
      `INSERT INTO students (name, class, class_id, roll_no, parent_name, contact, status)
       VALUES ($1,$2,$3,$4,'Parent','03000000000','active') RETURNING student_id`,
      [name, cls, classId, roll]);
    return rr.rows[0].student_id;
  };
  const stuA = await mkStudent('Zainab Kid', 'Mont 1', mont1.class_id, 'LA-0001');
  await mkStudent('Second Kid', 'Mont 1', mont1.class_id, 'LA-0002');
  await mkStudent('Otherclass Kid', 'Class 1', class1.class_id, 'LA-0003');
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ($1,'zainab@example.com',$2,'student','Zainab Kid',$1, FALSE)`, [stuA, hash]);

  // Tasks for A and B.
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await post(admin, '/api/tasks', {
    task_name: 'Check Mont copies', assigned_teacher_id: teacherA.teacher_id,
    due_date: tomorrow, description: 'Mark the homework copies',
  });
  await post(admin, '/api/tasks', {
    task_name: 'Prepare English test', assigned_teacher_id: teacherB.teacher_id,
    due_date: tomorrow, description: 'For Class 1',
  });

  const loginA = await login('ayesha@littelangle.com', 'TeachPass123', 'teacher');
  check('teacher login returns last_login', !!(loginA.body.user && loginA.body.user.last_login));
  const tA = { headers: { Authorization: `Bearer ${loginA.body.token}` } };
  const tB = await authOf('bilal@littelangle.com', 'TeachPass123', 'teacher');
  const stu = await authOf(stuA, 'TestPass123', 'student');

  // ---- Profile / me ----
  r = await get(tA, '/api/auth/me');
  const me = r.body.data || {};
  check('/me email is the email', me.email === 'ayesha@littelangle.com', JSON.stringify(me).slice(0, 200));
  check('/me username present', me.username === 'ayesha@littelangle.com');
  check('/me full name', me.name === 'Ayesha Teacher');
  check('/me department + subject + phone', me.department === 'Science'
    && (me.subject === 'Mathematics' || me.specialization === 'Mathematics')
    && me.phone === '03001112223');
  check('/me last_login real after login', !!me.last_login);
  check('/me teacher_id present', me.teacher_id === teacherA.teacher_id);

  // ---- Classes scoping ----
  r = await get(tA, '/api/classes?limit=100');
  check('teacher A classes = only Mont 1',
    r.body.data.length === 1 && r.body.data[0].class_name === 'Mont 1',
    JSON.stringify(r.body.data.map((c) => c.class_name)));
  r = await get(tA, `/api/classes/${class1.class_id}`);
  check('teacher A other class detail -> 404', r.status === 404);
  r = await get(admin, '/api/classes?limit=100');
  check('admin classes unscoped (2)', r.body.data.length === 2);
  r = await get(tB, '/api/classes?limit=100');
  check('teacher B classes = only Class 1',
    r.body.data.length === 1 && r.body.data[0].class_name === 'Class 1');

  // ---- Subjects scoping (direct + via lecture) ----
  r = await get(tA, '/api/subjects?limit=100');
  const aSubjects = r.body.data.map((s) => s.subject_name).sort();
  check('teacher A subjects = Computer (lecture) + Mathematics (direct)',
    JSON.stringify(aSubjects) === JSON.stringify(['Computer', 'Mathematics']),
    JSON.stringify(aSubjects));
  r = await get(tA, `/api/subjects/${english.subject_id}`);
  check('teacher A other subject detail -> 404', r.status === 404);
  r = await get(admin, '/api/subjects?limit=100');
  check('admin subjects unscoped (3)', r.body.data.length === 3);

  // ---- Lectures + teachers scoping ----
  r = await get(tA, '/api/lecture-assignments?limit=100');
  check('teacher A lectures = own only',
    r.body.data.length === 1 && r.body.data[0].teacher_id === teacherA.teacher_id);
  r = await get(tA, '/api/teachers?limit=100');
  check('teacher A teachers list = self only',
    r.body.data.length === 1 && r.body.data[0].teacher_id === teacherA.teacher_id);
  r = await get(tA, `/api/teachers/${teacherB.teacher_id}`);
  check('teacher A other teacher detail -> 404', r.status === 404);
  r = await get(admin, '/api/teachers?limit=100');
  check('admin teachers unscoped (2)', r.body.data.length === 2);

  // ---- Dashboard summary scoping ----
  r = await get(tA, '/api/dashboard/summary');
  const sum = r.body.data || {};
  check('teacher summary students = own class (2)', sum.students === 2, JSON.stringify(sum));
  check('teacher summary classes/subjects scoped', sum.classes === 1 && sum.subjects === 2);
  check('teacher summary fees hidden (0)', sum.fees_pending === 0 && sum.fees_collected === 0);
  r = await get(admin, '/api/dashboard/summary');
  check('admin summary unscoped students (3)', (r.body.data || {}).students === 3);

  // ---- Reports scoping ----
  r = await get(tA, '/api/reports/charts');
  const charts = r.body.data || {};
  check('teacher charts students_by_class = Mont 1 only',
    JSON.stringify(charts.students_by_class) === JSON.stringify([{ class_name: 'Mont 1', students: 2 }]),
    JSON.stringify(charts.students_by_class));
  check('teacher charts totals scoped + fees empty',
    charts.totals && charts.totals.students === 2 && charts.totals.classes === 1
    && charts.totals.fee_vouchers === 0 && charts.totals.fee_collected === 0);
  r = await get(admin, '/api/reports/charts');
  check('admin charts unscoped totals', (r.body.data.totals || {}).students === 3);

  // ---- Exams + payroll scoping ----
  await post(admin, '/api/exams', {
    exam_name: 'Mont Maths Test', class_id: mont1.class_id, class_name: 'Mont 1',
    subject_id: maths.subject_id, subject_name: 'Mathematics',
    student_id: stuA, student_name: 'Zainab Kid', marks_obtained: 80, total_marks: 100,
  });
  await post(admin, '/api/exams', {
    exam_name: 'Class1 English Test', class_id: class1.class_id, class_name: 'Class 1',
    subject_id: english.subject_id, subject_name: 'English',
    student_name: 'Otherclass Kid', marks_obtained: 70, total_marks: 100,
  });
  r = await get(tA, '/api/exams?limit=100');
  check('teacher exams = own class/subject only',
    r.body.data.length === 1 && r.body.data[0].exam_name === 'Mont Maths Test',
    JSON.stringify(r.body.data.map((e) => e.exam_name)));
  r = await get(stu, '/api/exams?limit=100');
  check('student exams = own only',
    r.body.data.length === 1 && r.body.data[0].student_id === stuA);
  await post(admin, '/api/payroll', {
    teacher_id: teacherA.teacher_id, teacher_name: 'Ayesha Teacher',
    month: 'December', year: 2026, basic_salary: 50000, net_salary: 50000,
  });
  await post(admin, '/api/payroll', {
    teacher_id: teacherB.teacher_id, teacher_name: 'Bilal Teacher',
    month: 'December', year: 2026, basic_salary: 60000, net_salary: 60000,
  });
  r = await get(tA, '/api/payroll?limit=100');
  check('teacher payroll = own salary only',
    r.body.data.length === 1 && Number(r.body.data[0].net_salary) === 50000,
    JSON.stringify(r.body.data.map((x) => x.teacher_name)));
  r = await get(admin, '/api/payroll?limit=100');
  check('admin payroll unscoped (2)', r.body.data.length === 2);

  // ---- Global search ----
  const search = async (auth, q) => {
    const rr = await get(auth, `/api/search?q=${encodeURIComponent(q)}`);
    return (rr.body.data && rr.body.data.results) || [];
  };
  let results = await search(admin, 'Otherclass');
  check('admin search finds other-class student',
    results.some((x) => x.type === 'student' && x.title === 'Otherclass Kid'
      && x.url === '/admin/students.html'), JSON.stringify(results));
  results = await search(tA, 'Otherclass');
  check('teacher search excludes other-class student', results.length === 0, JSON.stringify(results));
  results = await search(tA, 'Zainab');
  check('teacher search finds own student -> classes page',
    results.some((x) => x.type === 'student' && x.title === 'Zainab Kid'
      && x.url === '/teacher/classes.html'), JSON.stringify(results));
  results = await search(tA, 'English');
  check('teacher search excludes other subject + other task', results.length === 0,
    JSON.stringify(results));
  results = await search(tA, 'Computer');
  check('teacher search finds lecture subject',
    results.some((x) => x.type === 'subject' && x.title === 'Computer'
      && x.url === '/teacher/subjects.html'), JSON.stringify(results));
  results = await search(tA, 'Check Mont');
  check('teacher search finds own task -> my-tasks',
    results.some((x) => x.type === 'task' && x.url === '/teacher/my-tasks.html'));
  results = await search(tA, 'Bilal');
  check('teacher search excludes other teacher', results.length === 0, JSON.stringify(results));
  results = await search(tA, 'Ayesha');
  check('teacher search finds self -> profile',
    results.some((x) => x.type === 'teacher' && x.url === '/teacher/profile.html'));
  results = await search(stu, 'Mathematics');
  check('student search finds own-class subject',
    results.some((x) => x.type === 'subject' && x.title === 'Mathematics'));
  results = await search(stu, 'English');
  check('student search excludes other-class subject', results.length === 0, JSON.stringify(results));
  results = await search(tA, 'x');
  check('search under 2 chars -> empty', results.length === 0);
  r = await call('/api/search?q=Zainab');
  check('search requires auth -> 401', r.status === 401);

  // ---- Static frontend checks ----
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const appJs = read('public/js/app.js');
  check('app.js search calls /api/search debounced',
    appJs.includes("api('/search?q='") && appJs.includes('setTimeout(function () { runSearch(q); }, 300)'));
  check('app.js search loading + no-results states',
    appJs.includes('Searching...') && appJs.includes('No results for'));
  check('app.js canonical search beats per-page stubs',
    appJs.includes('window.openSearch = lasOpenSearch'));
  check('app.js identity helper full name/initials/photo + me refresh',
    appJs.includes('function userInitials') && appJs.includes('loadMe().then')
    && appJs.includes("querySelectorAll('#profileImage, #headerProfileImage"));
  const tasksJs = read('public/js/tasks.js');
  check('my tasks row shows description + assigned date',
    tasksJs.includes('t.description') && tasksJs.includes('fmtDay(t.created_at)'));
  const myTasks = read('public/teacher/my-tasks.html');
  check('my tasks Assigned column + colspan 5',
    myTasks.includes('<th>Assigned</th>') && myTasks.includes('colspan="5"'));
  const profile = read('public/teacher/profile.html');
  check('profile role capitalized + department/subject/phone/last login',
    profile.includes('roleLabel(me.role)') && profile.includes("item('Department',me.department)")
    && profile.includes("item('Phone',me.phone)") && profile.includes('fmtDate(me.last_login)'));
  const dash = read('public/teacher/teacher-dashboard.html');
  check('dashboard deterministic awaited load',
    dash.includes('await loadPendingTasks()') && dash.includes('Loading recent activity'));
  check('dashboard no whole-teachers fetch, own-class recent activity',
    !dash.includes("apiList('/teachers") && dash.includes('myClassNames[a.class_name]'));
  check('dashboard subjects no fallback to all',
    !dash.includes('mine.length ? mine : subjects'));

  server.close();
  console.log(`test-teacher-scope-search: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
