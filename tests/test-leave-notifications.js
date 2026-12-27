// Leave Management + notifications + teacher Exams/Salary removal
// (Sofia, 2026-12-27): teacher -> coordinator -> admin final approval,
// rejection reasons visible to teacher, header-bell notifications for
// leave/tasks/attendance-task/events/fees/admissions, teacher exams and
// payroll blocked. pg-mem only — live Neon is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-leave-notifications';
process.env.DATABASE_URL = 'postgres://test:test@localhost/test';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
const PW = 'Test' + 'Pass123';

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (leave_requests + notifications)', true);

  const hash = await bcrypt.hash(PW, 10);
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
  const login = (username, role) =>
    call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password: PW, role }) });
  const authOf = async (username, role) => {
    const r = await login(username, role);
    return { headers: { Authorization: `Bearer ${r.body.token}` } };
  };
  const post = (auth, p, body) => call(p, { ...auth, method: 'POST', body: JSON.stringify(body || {}) });
  const patch = (auth, p, body) => call(p, { ...auth, method: 'PATCH', body: JSON.stringify(body || {}) });
  const get = (auth, p) => call(p, { ...auth });
  const del = (auth, p) => call(p, { ...auth, method: 'DELETE' });
  const notifs = async (auth) => (await get(auth, '/api/notifications?limit=100')).body.data;
  const hasNotif = async (auth, type, text) => {
    const d = await notifs(auth);
    return d.notifications.some((n) => n.type === type && (!text || (n.title + ' ' + (n.message || '')).includes(text)));
  };

  const admin = await authOf('testadmin', 'admin');

  // Coordinator + two teachers (creation itself must notify).
  let r = await post(admin, '/api/coordinators', {
    first_name: 'Fatima', last_name: 'Noor', phone: '03001234567',
    email: 'fatima@example.com', emergency_contact_name: 'Sister',
    emergency_contact: '03007654321', department: 'General', portal_password: PW,
  });
  check('coordinator created', r.status === 201, JSON.stringify(r.body).slice(0, 200));
  const coord = await authOf('fatima@example.com', 'coordinator');
  check('coordinator welcome notification', await hasNotif(coord, 'welcome', 'coordinator account'));

  const mkTeacher = async (first, email) => {
    const rr = await post(admin, '/api/teachers', {
      first_name: first, last_name: 'Teacher', phone: '03001112223', email,
      emergency_contact_name: 'Brother', emergency_contact: '03004445556',
      department: 'Science', specialization: 'Mathematics', portal_password: PW,
    });
    return rr.body.data;
  };
  const teacherA = await mkTeacher('Ayesha', 'ayesha@example.com');
  const teacherB = await mkTeacher('Bilal', 'bilal@example.com');
  check('teachers created', !!(teacherA && teacherB));
  const tA = await authOf('ayesha@example.com', 'teacher');
  const tB = await authOf('bilal@example.com', 'teacher');
  check('teacher welcome notification', await hasNotif(tA, 'welcome', 'teacher account'));
  check('coordinator notified of new teacher', await hasNotif(coord, 'teacher_created', 'Bilal'));

  // Student + login (for fee notifications).
  const stuRow = (await db.query(
    `INSERT INTO students (student_id, name, class, roll_no, parent_name, contact, status)
     VALUES ('ST900','Zainab Kid','Mont 1','LA-0900','Parent','03000000000','active') RETURNING student_id`)).rows[0];
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('ST900','zainab@example.com',$1,'student','Zainab Kid','ST900', FALSE)`, [hash]);
  const stu = await authOf('ST900', 'student');

  // ---- Leave validation ----
  r = await post(tA, '/api/leaves', { leave_type: 'Sick Leave', from_date: '2027-01-10', to_date: '2027-01-09', reason: 'Fever' });
  check('to before from rejected', r.status === 400);
  r = await post(tA, '/api/leaves', { leave_type: 'Sick Leave', from_date: '2027-01-10', to_date: '2027-01-10', reason: '' });
  check('missing reason rejected', r.status === 400);
  r = await post(tA, '/api/leaves', { leave_type: 'Holiday', from_date: '2027-01-10', to_date: '2027-01-10', reason: 'x' });
  check('bad leave type rejected', r.status === 400);
  r = await post(admin, '/api/leaves', { leave_type: 'Sick Leave', from_date: '2027-01-10', to_date: '2027-01-10', reason: 'x' });
  check('admin cannot submit teacher leave', r.status === 403);
  r = await post(stu, '/api/leaves', { leave_type: 'Sick Leave', from_date: '2027-01-10', to_date: '2027-01-10', reason: 'x' });
  check('student cannot submit leave', r.status === 403);

  // ---- Flow 1: coordinator rejects with reason ----
  r = await post(tA, '/api/leaves', {
    leave_type: 'Sick Leave', duration_type: 'Full Day',
    from_date: '2027-01-10', to_date: '2027-01-11', reason: 'High fever',
  });
  check('leave submitted -> Pending Coordinator', r.status === 201 && r.body.data.status === 'Pending Coordinator',
    JSON.stringify(r.body).slice(0, 200));
  const leave1 = r.body.data.leave_id;
  check('coordinator notified of leave submission', await hasNotif(coord, 'leave_submitted', 'Ayesha'));
  check('admin NOT notified before coordinator step', !(await hasNotif(admin, 'leave_submitted', 'Ayesha')));

  r = await post(tA, '/api/leaves', { leave_type: 'Casual Leave', from_date: '2027-01-11', to_date: '2027-01-12', reason: 'Overlap' });
  check('overlapping live request blocked 409', r.status === 409, `got ${r.status}`);

  r = await post(admin, `/api/leaves/${leave1}/admin-decision`, { action: 'approve' });
  check('admin cannot bypass coordinator (409)', r.status === 409, `got ${r.status}`);
  r = await post(coord, `/api/leaves/${leave1}/admin-decision`, { action: 'approve' });
  check('coordinator cannot do admin decision (403)', r.status === 403);
  r = await post(tA, `/api/leaves/${leave1}/coordinator-decision`, { action: 'approve' });
  check('teacher cannot decide own leave (403)', r.status === 403);
  r = await post(coord, `/api/leaves/${leave1}/coordinator-decision`, { action: 'reject', note: '' });
  check('coordinator reject without reason blocked', r.status === 400);
  r = await post(coord, `/api/leaves/${leave1}/coordinator-decision`, { action: 'reject', note: 'Exams week, please apply next week.' });
  check('coordinator rejects -> Rejected', r.status === 200 && r.body.data.status === 'Rejected'
    && r.body.data.rejected_by_role === 'coordinator');
  r = await get(tA, `/api/leaves/${leave1}`);
  check('teacher sees rejection + reason', r.body.data.status === 'Rejected'
    && r.body.data.coordinator_note.includes('Exams week'));
  check('teacher notified of coordinator rejection with reason',
    await hasNotif(tA, 'leave_rejected', 'Exams week'));
  r = await post(admin, `/api/leaves/${leave1}/admin-decision`, { action: 'approve' });
  check('coordinator-rejected never reaches admin (409)', r.status === 409);

  // ---- Flow 2: coordinator approves, admin rejects ----
  r = await post(tA, '/api/leaves', {
    leave_type: 'Casual Leave', duration_type: 'Half Day',
    from_date: '2027-02-01', to_date: '2027-02-01',
    start_time: '08:00', end_time: '12:00', reason: 'Bank work',
  });
  const leave2 = r.body.data.leave_id;
  check('half-day leave submitted with times', r.status === 201 && r.body.data.start_time === '08:00');
  r = await post(coord, `/api/leaves/${leave2}/coordinator-decision`, { action: 'approve', note: 'Ok from my side' });
  check('coordinator approve -> Pending Admin', r.status === 200 && r.body.data.status === 'Pending Admin');
  check('admin notified after coordinator approval', await hasNotif(admin, 'leave_forwarded', 'Ayesha'));
  check('teacher notified coordinator approved', await hasNotif(tA, 'leave_coordinator_approved'));
  r = await post(coord, `/api/leaves/${leave2}/coordinator-decision`, { action: 'approve' });
  check('coordinator cannot decide twice (409)', r.status === 409);
  r = await post(admin, `/api/leaves/${leave2}/admin-decision`, { action: 'reject', note: '' });
  check('admin reject without reason blocked', r.status === 400);
  r = await post(admin, `/api/leaves/${leave2}/admin-decision`, { action: 'reject', note: 'Inspection day.' });
  check('admin rejects -> Rejected by admin', r.status === 200 && r.body.data.status === 'Rejected'
    && r.body.data.rejected_by_role === 'admin');
  check('teacher notified admin rejection reason', await hasNotif(tA, 'leave_rejected', 'Inspection day'));
  check('coordinator notified of final decision', await hasNotif(coord, 'leave_final', 'rejected'));

  // ---- Flow 3: full approval ----
  r = await post(tB, '/api/leaves', {
    leave_type: 'Annual Leave', from_date: '2027-03-01', to_date: '2027-03-03', reason: 'Family trip',
  });
  const leave3 = r.body.data.leave_id;
  await post(coord, `/api/leaves/${leave3}/coordinator-decision`, { action: 'approve' });
  r = await post(admin, `/api/leaves/${leave3}/admin-decision`, { action: 'approve', note: 'Enjoy' });
  check('full flow -> Approved final', r.status === 200 && r.body.data.status === 'Approved' && r.body.data.days === 3);
  check('teacher notified leave approved', await hasNotif(tB, 'leave_approved'));

  // ---- Cancel + isolation + stats ----
  r = await post(tB, '/api/leaves', { leave_type: 'Personal Leave', from_date: '2027-04-01', to_date: '2027-04-01', reason: 'Errand' });
  const leave4 = r.body.data.leave_id;
  r = await patch(tA, `/api/leaves/${leave4}/cancel`);
  check('other teacher cannot cancel (403)', r.status === 403);
  r = await patch(tB, `/api/leaves/${leave4}/cancel`);
  check('teacher cancels own pending request', r.status === 200 && r.body.data.status === 'Cancelled');
  check('managers notified of cancellation', await hasNotif(coord, 'leave_cancelled', 'Bilal'));

  r = await get(tA, '/api/leaves?limit=100');
  check('teacher list = own only', r.body.data.length === 2
    && r.body.data.every((l) => l.teacher_id === teacherA.teacher_id));
  r = await get(tB, `/api/leaves/${leave1}`);
  check('other teacher detail blocked 403', r.status === 403);
  r = await get(coord, '/api/leaves?limit=100');
  check('coordinator sees all requests', r.body.data.length === 4);
  r = await get(admin, '/api/leaves/stats');
  check('admin stats counts', r.body.data.total === 4 && r.body.data.approved === 1
    && r.body.data.rejected === 2 && r.body.data.cancelled === 1 && r.body.data.awaiting_me === 0);
  r = await get(coord, '/api/leaves?status=Approved');
  check('status filter works', r.body.data.length === 1 && r.body.data[0].leave_id === leave3);

  // ---- Task notifications ----
  r = await post(coord, '/api/tasks', {
    task_name: 'Prepare test papers', assigned_teacher_id: teacherA.teacher_id,
    due_date: '2027-01-20', description: 'Maths unit 3',
  });
  check('task created by coordinator', r.status === 201);
  const taskId = r.body.data.task_id;
  check('teacher notified task assigned', await hasNotif(tA, 'task_assigned', 'Prepare test papers'));
  r = await patch(tA, `/api/tasks/${taskId}/status`, { status: 'In Progress' });
  check('teacher sets task In Progress', r.status === 200);
  check('creator notified of status change', await hasNotif(coord, 'task_status', 'In Progress'));
  check('non-creator admin not spammed with task status', !(await hasNotif(admin, 'task_status', 'Prepare test papers')));

  // ---- Attendance task notifications ----
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  r = await post(coord, '/api/attendance-assignments', { teacher_id: teacherA.teacher_id, assignment_date: today });
  check('attendance assigned', r.status === 201, JSON.stringify(r.body).slice(0, 150));
  check('teacher notified attendance assigned', await hasNotif(tA, 'attendance_assigned', today));
  check('admin notified attendance assigned', await hasNotif(admin, 'attendance_assigned', 'Ayesha'));
  r = await post(coord, '/api/attendance-assignments', { teacher_id: teacherB.teacher_id, assignment_date: today });
  check('attendance replaced', r.status === 201);
  check('previous teacher notified unassigned', await hasNotif(tA, 'attendance_unassigned', today));
  check('new teacher notified assigned', await hasNotif(tB, 'attendance_assigned', today));
  r = await del(coord, `/api/attendance-assignments/${today}`);
  check('attendance assignment removed', r.status === 200);
  check('teacher notified assignment removed', await hasNotif(tB, 'attendance_unassigned', today));

  // ---- Event notifications (all except actor) ----
  r = await post(admin, '/api/events', {
    title: 'Sports Day', event_date: '2027-02-15', event_time: '09:00',
    category: 'Sports', location: 'School ground',
  });
  check('event created', r.status === 201);
  const eventId = r.body.data.event_id;
  check('teacher notified of event', await hasNotif(tA, 'event_created', 'Sports Day'));
  check('student notified of event', await hasNotif(stu, 'event_created', 'Sports Day'));
  check('coordinator notified of event', await hasNotif(coord, 'event_created', 'Sports Day'));
  check('actor not notified of own event', !(await hasNotif(admin, 'event_created', 'Sports Day')));
  r = await call(`/api/events/${eventId}`, { ...admin, method: 'PUT', body: JSON.stringify({ event_time: '10:00' }) });
  check('event updated', r.status === 200);
  check('teacher notified event updated', await hasNotif(tA, 'event_updated', 'Sports Day'));

  // ---- Fee voucher + payment notifications ----
  r = await post(coord, '/api/fees', {
    student_id: stuRow.student_id, month: 'January', year: 2027, tuition_fee: 5000,
  });
  check('fee voucher created', r.status === 201, JSON.stringify(r.body).slice(0, 200));
  const feeId = r.body.data.fee_id;
  check('student notified fee voucher', await hasNotif(stu, 'fee_voucher', 'January'));
  check('admin notified fee voucher', await hasNotif(admin, 'fee_voucher', 'Zainab'));
  r = await post(coord, `/api/fees/${feeId}/pay`, { amount: 5000, payment_method: 'Cash' });
  check('fee paid', r.status === 201, JSON.stringify(r.body).slice(0, 150));
  check('student notified fee paid', await hasNotif(stu, 'fee_paid'));
  check('admin notified fee paid', await hasNotif(admin, 'fee_paid', 'Zainab'));

  // ---- Student admission notification ----
  r = await post(coord, '/api/students', {
    first_name: 'New', last_name: 'Kid', class: 'Mont 1',
    parent_name: 'Parent', contact: '03000000001',
  });
  check('student admitted', r.status === 201, JSON.stringify(r.body).slice(0, 200));
  check('admin notified new student', await hasNotif(admin, 'student_created', 'New Kid'));

  // ---- Notification read behaviour + isolation ----
  let d = await notifs(tA);
  check('unread count present', d.unread_count > 0 && d.unread_count === d.notifications.filter((n) => !n.is_read).length);
  const firstId = d.notifications[0].notification_id;
  r = await patch(tB, `/api/notifications/${firstId}/read`);
  check('cannot mark another user notification read (404)', r.status === 404);
  r = await patch(tA, `/api/notifications/${firstId}/read`);
  check('mark one read', r.status === 200 && r.body.data.is_read === true);
  r = await post(tA, '/api/notifications/read-all');
  check('mark all read', r.status === 200 && r.body.data.unread_count === 0);
  d = await notifs(tA);
  check('unread zero after read-all', d.unread_count === 0);
  r = await get(tA, '/api/notifications/unread-count');
  check('unread-count endpoint', r.body.data.unread_count === 0);

  // ---- Teacher Exams / Salary removal ----
  r = await get(tA, '/api/exams?limit=100');
  check('teacher exams API 403', r.status === 403);
  r = await get(tA, '/api/payroll?limit=100');
  check('teacher payroll API 403', r.status === 403);
  r = await get(admin, '/api/exams?limit=100');
  check('admin exams still work', r.status === 200);
  r = await get(admin, '/api/payroll?limit=100');
  check('admin payroll still works', r.status === 200);
  r = await get(coord, '/api/payroll?limit=100');
  check('coordinator payroll still works', r.status === 200);
  r = await get(stu, '/api/exams?limit=100');
  check('student exams still own-scoped', r.status === 200);

  // ---- Static: pages, sidebars, bell, leave UI ----
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const teacherDir = path.join(__dirname, '..', 'public', 'teacher');
  for (const page of fs.readdirSync(teacherDir).filter((f) => f.endsWith('.html'))) {
    const html = read('public/teacher/' + page);
    if (page === 'exams.html' || page === 'salary.html') {
      check(page + ' redirect stub to dashboard', html.includes('location.replace')
        && html.includes('/teacher/teacher-dashboard.html'));
    } else {
      check(page + ' no Exams/Salary links', !html.includes('href="/teacher/exams.html"')
        && !html.includes('href="/teacher/salary.html"'));
    }
  }
  const tLeave = read('public/teacher/leave.html');
  check('teacher leave form fields', ['f_leave_type', 'f_leave_duration', 'f_leave_from', 'f_leave_to',
    'f_leave_start', 'f_leave_end', 'f_leave_reason'].every((id) => tLeave.includes('id="' + id + '"')));
  check('teacher leave mode + leave.js', tLeave.includes('data-leave-mode="teacher"') && tLeave.includes('/js/leave.js'));
  for (const [portal, mode] of [['admin', 'admin'], ['coordinator', 'coordinator']]) {
    const html = read(`public/${portal}/leave-requests.html`);
    check(portal + ' leave-requests page', html.includes(`data-leave-mode="${mode}"`)
      && html.includes('/js/leave.js') && html.includes('leaveDecisionModal')
      && html.includes('statLeaveAwaiting'));
    check(portal + ' sidebar Leave Requests link', html.includes(`href="/${portal}/leave-requests.html"`));
    const tasks = read(`public/${portal}/tasks.html`);
    check(portal + ' tasks sidebar has Leave Requests', tasks.includes(`href="/${portal}/leave-requests.html"`));
  }
  const appJs = read('public/js/app.js');
  check('bell canonical + poll + loader-excluded', appJs.includes('/notifications?limit=30')
    && appJs.includes('setInterval(refresh, 60000)')
    && appJs.includes("indexOf('/api/notifications') === 0")
    && appJs.includes('window.toggleNotifications = lasToggleNotifications'));
  const leaveJs = read('public/js/leave.js');
  check('leave.js timeline + decisions', leaveJs.includes('Approval Progress')
    && leaveJs.includes('coordinator-decision') && leaveJs.includes('admin-decision'));
  for (const p of ['public/teacher/leave.html', 'public/admin/leave-requests.html', 'public/coordinator/leave-requests.html']) {
    const html = read(p);
    let okParse = true;
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      try { new vm.Script(m[1]); } catch (e) { okParse = false; }
    }
    check(p + ' inline scripts parse', okParse);
  }

  console.log(`\ntest-leave-notifications: ${passed} passed, ${failed} failed`);
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
