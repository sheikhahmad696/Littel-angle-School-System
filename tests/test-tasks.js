// Local tests for Tasks + Attendance Task (Sofia, 2026-12-24):
// coordinator/admin assign tasks to teachers; teachers see only their own
// and update only status; ONE teacher per day marks attendance, enforced
// on mark/bulk/scan/edit; admin/coordinator always unrestricted.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-tasks';
process.env.DATABASE_URL = 'postgres://unused-in-tests';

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

function todayPKT() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}
function shiftDay(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (tasks + attendance_assignments tables)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE),
            ('ST999','student@example.com',$1,'student','Test Student','ST999', FALSE)`, [hash]);
  const stu = await db.query(
    `INSERT INTO students (name, class, roll_no, parent_name, contact, status)
     VALUES ('Scan Kid','Class 1','LA-0001','Parent','03000000000','active') RETURNING student_id`);
  const studentId = stu.rows[0].student_id;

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
  const put = (auth, p, body) => call(p, { ...auth, method: 'PUT', body: JSON.stringify(body) });
  const patch = (auth, p, body) => call(p, { ...auth, method: 'PATCH', body: JSON.stringify(body) });
  const del = (auth, p) => call(p, { ...auth, method: 'DELETE' });

  const admin = await authOf('testadmin', 'TestPass123', 'admin');
  const student = await authOf('ST999', 'TestPass123', 'student');

  // Coordinator + two teachers with known portal passwords.
  let r = await post(admin, '/api/coordinators', {
    first_name: 'Fatima', last_name: 'Noor', phone: '03001234567',
    email: 'fatima@littelangle.com', emergency_contact_name: 'Sister',
    emergency_contact: '03007654321', portal_password: 'CoordPass123',
  });
  check('admin creates coordinator', r.status === 201, `got ${r.status}`);
  const coord = await authOf('fatima@littelangle.com', 'CoordPass123', 'coordinator');

  const mkTeacher = async (first, email) => {
    const rr = await post(coord, '/api/teachers', {
      first_name: first, last_name: 'Teacher', phone: '03001112223', email,
      emergency_contact_name: 'Brother', emergency_contact: '03004445556',
      department: 'Science', portal_password: 'TeachPass123',
    });
    return rr.body.data;
  };
  const teacherA = await mkTeacher('Ayesha', 'ayesha@littelangle.com');
  const teacherB = await mkTeacher('Bilal', 'bilal@littelangle.com');
  check('coordinator creates two teachers', !!(teacherA && teacherB && teacherA.teacher_id !== teacherB.teacher_id));
  const tA = await authOf('ayesha@littelangle.com', 'TeachPass123', 'teacher');
  const tB = await authOf('bilal@littelangle.com', 'TeachPass123', 'teacher');

  const today = todayPKT();
  const yesterday = shiftDay(today, -1);
  const tomorrow = shiftDay(today, 1);

  // ---- Tasks CRUD ----
  r = await post(coord, '/api/tasks', {
    task_name: 'Prepare monthly test papers', assigned_teacher_id: teacherA.teacher_id,
    due_date: tomorrow, description: 'Class 5 maths + english', status: 'Completed',
  });
  check('coordinator creates task for teacher A -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const task1 = r.body.data || {};
  check('create forces Pending even if manager sends Completed + teacher name joined',
    task1.task_name === 'Prepare monthly test papers' && task1.status === 'Pending'
    && task1.teacher_name === 'Ayesha Teacher' && task1.due_date === tomorrow && task1.is_overdue === false);

  r = await post(admin, '/api/tasks', {
    task_name: 'Overdue register check', teacher_id: teacherB.teacher_id, due_date: yesterday,
  });
  check('admin creates task (teacher_id alias) -> 201 overdue flagged',
    r.status === 201 && r.body.data.is_overdue === true, `got ${r.status}`);
  const task2 = r.body.data || {};

  r = await post(coord, '/api/tasks', { assigned_teacher_id: teacherA.teacher_id, due_date: tomorrow });
  check('missing task name -> 400', r.status === 400, `got ${r.status}`);
  r = await post(coord, '/api/tasks', { task_name: 'X', assigned_teacher_id: 99999, due_date: tomorrow });
  check('nonexistent teacher -> 400', r.status === 400, `got ${r.status}`);
  r = await post(coord, '/api/tasks', { task_name: 'X', assigned_teacher_id: teacherA.teacher_id, due_date: 'not-a-date' });
  check('invalid due date -> 400', r.status === 400, `got ${r.status}`);
  r = await post(tA, '/api/tasks', { task_name: 'Self task', assigned_teacher_id: teacherA.teacher_id, due_date: tomorrow });
  check('teacher cannot create tasks -> 403', r.status === 403, `got ${r.status}`);
  r = await post(student, '/api/tasks', { task_name: 'X', assigned_teacher_id: teacherA.teacher_id, due_date: tomorrow });
  check('student cannot create tasks -> 403', r.status === 403, `got ${r.status}`);

  r = await call('/api/tasks?limit=100', coord);
  check('coordinator lists all tasks', r.status === 200 && r.body.data.length === 2);
  r = await call(`/api/tasks?teacher_id=${teacherA.teacher_id}`, admin);
  check('filter by teacher', r.status === 200 && r.body.data.length === 1 && r.body.data[0].task_id === task1.task_id);
  r = await call('/api/tasks?overdue=1', coord);
  check('filter overdue', r.status === 200 && r.body.data.length === 1 && r.body.data[0].task_id === task2.task_id);
  r = await call('/api/tasks/stats', coord);
  check('task stats', r.status === 200 && r.body.data.total === 2 && r.body.data.pending === 2 && r.body.data.overdue === 1,
    JSON.stringify(r.body.data));

  // Teacher own-only visibility.
  r = await call('/api/tasks?limit=100', tA);
  check('teacher A sees only own task', r.status === 200 && r.body.data.length === 1 && r.body.data[0].task_id === task1.task_id);
  r = await call(`/api/tasks/${task2.task_id}`, tA);
  check('teacher A cannot view teacher B task -> 403', r.status === 403, `got ${r.status}`);
  r = await call('/api/tasks', student);
  check('student list tasks -> 403', r.status === 403, `got ${r.status}`);

  // Teacher status-only update; cannot edit other fields.
  r = await patch(tA, `/api/tasks/${task1.task_id}/status`, { status: 'In Progress', task_name: 'Hacked name', due_date: yesterday });
  check('teacher updates own task status', r.status === 200 && r.body.data.status === 'In Progress'
    && r.body.data.task_name === 'Prepare monthly test papers' && r.body.data.due_date === tomorrow,
    `got ${r.status} ${JSON.stringify(r.body.data)}`);
  r = await patch(tA, `/api/tasks/${task2.task_id}/status`, { status: 'Completed' });
  check('teacher cannot update another teacher task -> 403', r.status === 403, `got ${r.status}`);
  r = await patch(tA, `/api/tasks/${task1.task_id}/status`, { status: 'Done' });
  check('invalid status -> 400', r.status === 400, `got ${r.status}`);
  r = await put(tA, `/api/tasks/${task1.task_id}`, { task_name: 'Renamed' });
  check('teacher full edit -> 403', r.status === 403, `got ${r.status}`);
  r = await del(tA, `/api/tasks/${task1.task_id}`);
  check('teacher delete -> 403', r.status === 403, `got ${r.status}`);

  // Manager cannot set status via PATCH either — teacher owns it.
  r = await patch(coord, `/api/tasks/${task1.task_id}/status`, { status: 'Completed' });
  check('coordinator cannot set task status -> 403', r.status === 403, `got ${r.status}`);
  r = await patch(admin, `/api/tasks/${task1.task_id}/status`, { status: 'Completed' });
  check('admin cannot set task status -> 403', r.status === 403, `got ${r.status}`);

  // Coordinator edit + reassign preserves teacher-set status, admin delete.
  r = await put(coord, `/api/tasks/${task1.task_id}`, {
    task_name: 'Prepare monthly test papers (revised)', assigned_teacher_id: teacherB.teacher_id,
    due_date: tomorrow, description: 'Updated', status: 'Completed',
  });
  check('coordinator edits + reassigns, status preserved (In Progress)', r.status === 200
    && r.body.data.assigned_teacher_id === teacherB.teacher_id && r.body.data.status === 'In Progress',
    `got ${r.status} ${JSON.stringify(r.body.data)}`);
  r = await call('/api/tasks?limit=100', tA);
  check('teacher A no longer sees reassigned task', r.status === 200 && r.body.data.length === 0);

  // ---- Attendance assignment: one teacher per day ----
  r = await call('/api/attendance-assignments/me/today', tA);
  check('me/today before assignment: not assigned', r.status === 200 && r.body.data.assigned === false && r.body.data.date === today);
  r = await call('/api/attendance-assignments/me/today', coord);
  check('me/today coordinator unrestricted', r.status === 200 && r.body.data.assigned === true && r.body.data.unrestricted === true);
  r = await call('/api/attendance-assignments/me/today', student);
  check('me/today student -> 403', r.status === 403, `got ${r.status}`);

  // Unassigned teachers cannot mark / bulk / scan.
  r = await post(tA, '/api/attendance/students', { ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', date: today, status: 'present' });
  check('unassigned teacher mark -> 403 clear message', r.status === 403 && /not assigned to mark attendance today/.test(r.body.message), `got ${r.status} ${r.body.message}`);
  r = await post(tB, '/api/attendance/students/bulk', { date: today, records: [{ ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', status: 'present' }] });
  check('unassigned teacher bulk -> 403', r.status === 403, `got ${r.status}`);
  r = await post(tA, '/api/attendance/scan', { payload: 'LA-0001' });
  check('unassigned teacher QR/manual scan -> 403', r.status === 403, `got ${r.status}`);

  // Teacher cannot assign; coordinator assigns A for today.
  r = await put(tA, '/api/attendance-assignments', { assignment_date: today, teacher_id: teacherA.teacher_id });
  check('teacher cannot assign attendance -> 403', r.status === 403, `got ${r.status}`);
  r = await put(coord, '/api/attendance-assignments', { assignment_date: today, teacher_id: teacherA.teacher_id });
  check('coordinator assigns teacher A today -> 201', r.status === 201 && r.body.data.teacher_id === teacherA.teacher_id, `got ${r.status}`);
  r = await call('/api/attendance-assignments/me/today', tA);
  check('me/today assigned teacher A', r.status === 200 && r.body.data.assigned === true);
  r = await call('/api/attendance-assignments/me/today', tB);
  check('me/today teacher B not assigned', r.status === 200 && r.body.data.assigned === false
    && r.body.data.teacher.teacher_id === teacherA.teacher_id);

  // Assigned teacher can mark + scan; other teacher still blocked.
  r = await post(tA, '/api/attendance/students', { ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', date: today, status: 'absent' });
  check('assigned teacher marks attendance -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const attId = r.body.data && r.body.data.attendance_id;
  r = await post(tA, '/api/attendance/scan', { payload: 'LA-0001' });
  check('assigned teacher scan marks present', r.status === 200 && r.body.data.status === 'present', `got ${r.status}`);
  r = await put(tB, `/api/attendance/students/${attId}`, { status: 'leave' });
  check('unassigned teacher edit attendance -> 403', r.status === 403, `got ${r.status}`);
  r = await put(tA, `/api/attendance/students/${attId}`, { status: 'late' });
  check('assigned teacher edits attendance', r.status === 200, `got ${r.status}`);
  // Assigned today does not grant other dates.
  r = await post(tA, '/api/attendance/students', { ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', date: yesterday, status: 'present' });
  check('assigned-today teacher marking yesterday -> 403', r.status === 403, `got ${r.status}`);

  // Second assign same date replaces — still exactly one row.
  r = await post(coord, '/api/attendance-assignments', { assignment_date: today, teacher_id: teacherB.teacher_id });
  check('re-assign same date replaces with teacher B', r.status === 201 && r.body.data.teacher_id === teacherB.teacher_id);
  r = await call('/api/attendance-assignments?limit=100', coord);
  check('exactly one assignment row for today (no duplicates)',
    r.status === 200 && r.body.data.filter((a) => String(a.assignment_date).slice(0, 10) === today).length === 1);
  r = await call('/api/attendance-assignments/me/today', tA);
  check('teacher A no longer assigned after replace', r.body.data.assigned === false);
  r = await post(tB, '/api/attendance/students/bulk', { date: today, records: [{ ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', status: 'present' }] });
  check('newly assigned teacher B bulk marks -> 201', r.status === 201, `got ${r.status}`);

  // Admin/coordinator always unrestricted, any date.
  r = await post(admin, '/api/attendance/students', { ref_id: studentId, name: 'Scan Kid', class_name: 'Class 1', date: yesterday, status: 'present' });
  check('admin marks any date unrestricted', r.status === 201, `got ${r.status}`);
  r = await post(coord, '/api/attendance/scan', { payload: 'LA-0001' });
  check('coordinator scan unrestricted (already marked ok)', r.status === 200, `got ${r.status}`);

  // History + single-date read + delete assignment.
  r = await put(admin, '/api/attendance-assignments', { assignment_date: tomorrow, teacher_id: teacherA.teacher_id });
  check('admin assigns tomorrow', r.status === 201, `got ${r.status}`);
  r = await call(`/api/attendance-assignments?date=${tomorrow}`, coord);
  check('read assignment by date', r.status === 200 && r.body.data.teacher_id === teacherA.teacher_id);
  r = await call('/api/attendance-assignments?limit=100', tA);
  check('teacher history list -> 403', r.status === 403, `got ${r.status}`);
  r = await del(coord, `/api/attendance-assignments/${tomorrow}`);
  check('coordinator deletes assignment', r.status === 200, `got ${r.status}`);
  r = await call(`/api/attendance-assignments?date=${tomorrow}`, coord);
  check('deleted assignment reads null', r.status === 200 && r.body.data === null);
  r = await del(coord, `/api/attendance-assignments/${tomorrow}`);
  check('delete missing assignment -> 404', r.status === 404, `got ${r.status}`);

  // Task delete by admin; cascade sanity via direct count.
  r = await del(admin, `/api/tasks/${task2.task_id}`);
  check('admin deletes task', r.status === 200, `got ${r.status}`);
  r = await call('/api/tasks?limit=100', coord);
  check('one task remains after delete', r.status === 200 && r.body.data.length === 1);

  // Teacher dashboard Pending Tasks widget wiring (regression: it was a
  // static 0 / "No pending tasks yet" that never fetched /api/tasks, and
  // View All pointed at leave.html while My Tasks showed a pending task).
  const dash = fs.readFileSync(path.join(__dirname, '..', 'public', 'teacher', 'teacher-dashboard.html'), 'utf8');
  check('dashboard widget fetches own tasks from /api/tasks', dash.includes("apiList('/tasks?limit=100')"));
  check('dashboard widget loads on page open', dash.includes('loadPendingTasks();'));
  check('dashboard widget counts Pending + In Progress', dash.includes("t.status === 'Pending' || t.status === 'In Progress'"));
  check('dashboard widget renders into pendingTasksList', dash.includes('id="pendingTasksList"') && dash.includes("getElementById('pendingTasksList')"));
  check('dashboard widget updates stat count/trend/footer',
    dash.includes("set('statTasks', pending + inProgress)")
    && dash.includes('id="statTasksTrend"') && dash.includes('id="statTasksFooter"'));
  check('dashboard empty state only when no open tasks', dash.includes('open.length ?') && dash.includes('No pending tasks yet.'));
  check('dashboard task click + View All go to My Tasks',
    dash.includes("function viewTasks() { window.location.href = '/teacher/my-tasks.html'; }")
    && dash.includes('<a href="/teacher/my-tasks.html" class="view-all-link">'));
  check('dashboard widget no longer links to leave page for tasks',
    !dash.includes("viewTasks() { window.location.href = '/teacher/leave.html'"));
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  check('tasks fetch counts toward global loader (no exclusion)',
    !appJs.includes("u.pathname === '/api/tasks'"));

  // Status input removed from manager modal (Sofia, 2026-12-27): teacher
  // sets status, coordinator/admin only see it. No mark-complete action.
  for (const portal of ['admin', 'coordinator']) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', portal, 'tasks.html'), 'utf8');
    check(`${portal} task modal has no Status input`, !page.includes('id="f_status"'));
    check(`${portal} task modal explains teacher-set status`,
      page.includes('Status starts as Pending'));
    check(`${portal} list still shows Status column + filter`,
      page.includes('<th>Status</th>') && page.includes('id="statusFilter"'));
  }
  const tasksJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tasks.js'), 'utf8');
  check('tasks.js sends no status on create/edit', !tasksJs.includes('f_status'));
  check('manager mark-complete action removed', !tasksJs.includes('completeTask'));
  check('teacher My Tasks status dropdown Pending/In Progress/Completed',
    tasksJs.includes("['Pending', 'In Progress', 'Completed']") && tasksJs.includes('updateMyTaskStatus'));

  // Route-mount regression (Sofia saw "API route not found: /api/tasks"
  // in the Create Task modal): the mounts must stay in src/app.js, the
  // Vercel entry api/index.js must build that same app, and vercel.json
  // must route /api/* to it. The POST checks above already prove the
  // routes answer through createApp(); these guard the deploy chain.
  const serverApp = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  check('src/app.js mounts /api/tasks', serverApp.includes("app.use('/api/tasks', taskRoutes)"));
  check('src/app.js mounts /api/attendance-assignments',
    serverApp.includes("app.use('/api/attendance-assignments', attendanceAssignmentRoutes)"));
  const apiEntry = fs.readFileSync(path.join(__dirname, '..', 'api', 'index.js'), 'utf8');
  check('api/index.js (Vercel entry) uses createApp from src/app',
    apiEntry.includes("require('../src/app')") && apiEntry.includes('createApp()'));
  const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  check('vercel.json routes /api/* to api/index.js',
    (vercel.routes || []).some((rt) => rt.src === '/api/(.*)' && rt.dest === '/api/index.js'));

  server.close();
  console.log(`test-tasks: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
