// Local tests for the Coordinator role (Sofia, 2026-12-24): admin creates
// coordinators like teachers; coordinator = full operational admin EXCEPT
// creating/editing/deleting admin or coordinator accounts.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-teacher-tests';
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

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
const DOC_PDF = { name: 'degree.pdf', type: 'application/pdf', data_url: 'data:application/pdf;base64,JVBERi0xLjQK' };

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (coordinators table + coordinator role)', true);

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
  const post = (auth, p, body) => call(p, { ...auth, method: 'POST', body: JSON.stringify(body) });
  const put = (auth, p, body) => call(p, { ...auth, method: 'PUT', body: JSON.stringify(body) });

  let r = await login('testadmin', 'TestPass123', 'admin');
  const auth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('admin login', r.status === 200 && !!r.body.token);

  const coordBody = {
    first_name: 'Fatima', last_name: 'Noor', guardian_name: 'M. Noor', gender: 'Female',
    phone: '03001234567', email: 'fatima@littelangle.com', address: 'Garden Town, Bahawalpur',
    cnic: '35202-1234567-8', qualification: 'M.A. Education', specialization: 'Administration',
    emergency_contact_name: 'Sister', emergency_contact: '03007654321',
    emergency_contact_address: 'Bahawalpur', department: 'General', designation: 'Academic Coordinator',
    joining_date: '2026-04-01', salary: 80000, status: 'active', notes: 'Main coordinator',
    portal_password: 'CoordPass123',
  };

  // Admin creates coordinator with typed portal password.
  r = await post(auth, '/api/coordinators', coordBody);
  check('admin creates coordinator -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const coord = r.body.data || {};
  check('coordinator fields stored', coord.name === 'Fatima Noor' && coord.designation === 'Academic Coordinator'
    && coord.qualification === 'M.A. Education' && coord.username === 'fatima@littelangle.com');
  check('typed password not echoed back', !('generated_password' in coord) && !('portal_password' in coord));

  // Duplicate email blocked, no half-created record.
  r = await post(auth, '/api/coordinators', { ...coordBody, first_name: 'Copy' });
  check('duplicate email -> 400', r.status === 400, `got ${r.status}`);
  r = await call('/api/coordinators?limit=100', auth);
  check('admin list has exactly 1 coordinator, omits documents',
    r.status === 200 && r.body.data.length === 1 && !('documents' in r.body.data[0]));

  // Coordinator login: role + redirect + must change password.
  r = await login('fatima@littelangle.com', 'CoordPass123', 'coordinator');
  check('coordinator login -> coordinator dashboard',
    r.status === 200 && r.body.user.role === 'coordinator'
    && r.body.redirectUrl === '/coordinator/coordinator-dashboard.html',
    `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  check('must change password on first sign-in', r.body.user.must_change_password === true);
  const cAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };

  // Own profile readable; coordinator list/detail blocked.
  r = await call('/api/coordinators/me', cAuth);
  check('coordinator GET own profile', r.status === 200 && r.body.data.email === 'fatima@littelangle.com');
  r = await call('/api/coordinators', cAuth);
  check('coordinator list coordinators -> 403', r.status === 403, `got ${r.status}`);
  r = await call(`/api/coordinators/${coord.coordinator_id}`, cAuth);
  check('coordinator view coordinator -> 403', r.status === 403, `got ${r.status}`);

  // --- Full operational access sample ---
  r = await post(cAuth, '/api/teachers', {
    first_name: 'Bilal', last_name: 'Ahmed', gender: 'Male', phone: '03001112223',
    email: 'bilal@littelangle.com', emergency_contact_name: 'Brother',
    emergency_contact: '03004445556', department: 'Science', salary: 60000,
    status: 'active', portal_password: 'TeachPass123',
  });
  check('coordinator creates teacher', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const teacher = r.body.data || {};
  r = await post(cAuth, '/api/teachers', {
    first_name: 'Incharge', last_name: 'One', gender: 'Female', phone: '03001112224',
    email: 'incharge@littelangle.com', emergency_contact_name: 'Mother',
    emergency_contact: '03004445557', department: 'General', salary: 65000,
    status: 'active', portal_password: 'TeachPass123',
  });
  const incharge = r.body.data || {};
  check('coordinator creates second teacher', r.status === 201);

  r = await post(cAuth, '/api/classes', { class_name: 'Class 1 A', grade_level: 'Class 1', class_teacher_id: incharge.teacher_id });
  check('coordinator creates class', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const cls = r.body.data || {};
  r = await post(cAuth, '/api/subjects', { subject_name: 'Mathematics', subject_code: 'MTH-1', class_id: cls.class_id, teacher_id: teacher.teacher_id });
  check('coordinator creates subject', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const subj = r.body.data || {};
  r = await post(cAuth, '/api/lecture-assignments', { class_id: cls.class_id, lecture_no: 2, subject_id: subj.subject_id, teacher_id: teacher.teacher_id });
  check('coordinator assigns lecture', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

  r = await post(cAuth, '/api/students', {
    first_name: 'Ali', last_name: 'Raza', class: 'Class 1 A', parent_name: 'Raza Sr',
    contact: '03009998887', gender: 'Male', status: 'active',
  });
  check('coordinator creates student', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const student = r.body.data || {};
  check('coordinator gets student QR payload', !!student.qr_payload);
  // Student portal login creation (student role only) works for coordinator.
  r = await post(cAuth, '/api/auth/users', {
    username: student.student_id, email: `${student.student_id.toLowerCase()}@littelangle.com`,
    password: 'StudentPass123', role: 'student', name: 'Ali Raza', ref_id: student.student_id,
  });
  check('coordinator creates student login', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

  r = await post(cAuth, '/api/fees', { student_id: student.student_id, student_name: 'Ali Raza', class_name: 'Class 1 A', month: 'December', year: 2026, amount: 5000 });
  check('coordinator creates fee voucher', r.status === 201 || r.status === 200, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const fee = r.body.data || {};
  r = await post(cAuth, `/api/fees/${fee.fee_id}/pay`, { amount: 5000, payment_method: 'Cash' });
  check('coordinator marks fee paid', r.status === 200 || r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

  r = await post(cAuth, '/api/attendance/students', { ref_id: student.student_id, name: 'Ali Raza', class_name: 'Class 1 A', date: '2026-12-24', status: 'present' });
  check('coordinator marks student attendance', r.status === 201 || r.status === 200, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await post(cAuth, '/api/attendance/teachers', { ref_id: 'T' + teacher.teacher_id, name: 'Bilal Ahmed', date: '2026-12-24', status: 'present' });
  check('coordinator marks teacher attendance', r.status === 201 || r.status === 200, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await call(`/api/students/${student.student_id}/card-token`, cAuth);
  check('coordinator gets card token', r.status === 200 && !!r.body.data.qr_payload);
  r = await post(cAuth, '/api/attendance/scan', { payload: r.body.data.qr_payload });
  check('coordinator QR attendance scan', r.status === 200 && r.body.data.status === 'present',
    `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

  r = await post(cAuth, '/api/events', { title: 'Annual Day', event_date: '2026-12-28', event_time: '10:00' });
  check('coordinator creates event', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const ev = r.body.data || {};
  r = await call(`/api/events/${ev.event_id}`, { ...cAuth, method: 'DELETE' });
  check('coordinator deletes event', r.status === 200);

  r = await call('/api/dashboard/summary', cAuth);
  check('coordinator dashboard summary', r.status === 200 && r.body.data.students === 1);
  r = await call('/api/reports/charts', cAuth);
  check('coordinator reports/charts', r.status === 200 && !!r.body.data.totals);
  r = await post(cAuth, '/api/exams', { exam_name: 'Mid Term', class_name: 'Class 1 A', subject_name: 'Mathematics', student_id: student.student_id, marks_obtained: 80, total_marks: 100 });
  check('coordinator creates exam record', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await post(cAuth, '/api/payroll', { teacher_id: teacher.teacher_id, teacher_name: 'Bilal Ahmed', month: 'December', year: 2026, basic_salary: 60000, net_salary: 60000 });
  check('coordinator creates payroll record', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await post(cAuth, '/api/fees/generate-monthly', {});
  check('coordinator fee generate-monthly', r.status === 200, `got ${r.status}`);

  // --- Blocked: admin/coordinator account management ---
  r = await post(cAuth, '/api/coordinators', { ...coordBody, email: 'second@littelangle.com' });
  check('coordinator creates coordinator -> 403', r.status === 403, `got ${r.status}`);
  r = await put(cAuth, `/api/coordinators/${coord.coordinator_id}`, { salary: 1 });
  check('coordinator edits coordinator -> 403', r.status === 403, `got ${r.status}`);
  r = await call(`/api/coordinators/${coord.coordinator_id}`, { ...cAuth, method: 'DELETE' });
  check('coordinator deletes coordinator -> 403', r.status === 403, `got ${r.status}`);
  r = await call('/api/auth/users', cAuth);
  check('coordinator lists users -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/auth/users', { username: 'evil', email: 'evil@littelangle.com', password: 'EvilPass123', role: 'admin' });
  check('coordinator creates admin via users -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/auth/users', { username: 'evil2', email: 'evil2@littelangle.com', password: 'EvilPass123', role: 'coordinator' });
  check('coordinator creates coordinator via users -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/teachers', {
    first_name: 'Evil', last_name: 'Admin', gender: 'Male', phone: '03001112225',
    email: 'eviladmin@littelangle.com', emergency_contact_name: 'X',
    emergency_contact: '03004445558', role: 'admin', portal_password: 'EvilPass123',
  });
  check('coordinator creates teacher with admin role -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/teachers', {
    first_name: 'Evil', last_name: 'Coord', gender: 'Male', phone: '03001112226',
    email: 'evilcoord@littelangle.com', emergency_contact_name: 'X',
    emergency_contact: '03004445559', role: 'coordinator', portal_password: 'EvilPass123',
  });
  check('coordinator creates teacher with coordinator role -> 403', r.status === 403, `got ${r.status}`);
  r = await put(cAuth, `/api/teachers/${teacher.teacher_id}`, { role: 'admin' });
  check('coordinator promotes teacher to admin -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/auth/reset-password', { email: 'testadmin@example.com', temporaryPassword: 'EvilPass123' });
  check('coordinator resets admin password -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/auth/reset-password', { email: 'fatima@littelangle.com', temporaryPassword: 'EvilPass123' });
  check('coordinator resets coordinator password -> 403', r.status === 403, `got ${r.status}`);
  r = await post(cAuth, '/api/auth/reset-password', { email: 'bilal@littelangle.com', temporaryPassword: 'TeachNew123' });
  check('coordinator resets teacher password', r.status === 200, `got ${r.status}`);

  // Change own password works for coordinator.
  r = await post(cAuth, '/api/auth/change-password', { currentPassword: 'CoordPass123', newPassword: 'CoordNew123' });
  check('coordinator change-password', r.status === 200, `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await login('fatima@littelangle.com', 'CoordNew123', 'coordinator');
  check('coordinator login with new password, must_change cleared',
    r.status === 200 && r.body.user.must_change_password === false);

  // Teacher/student still restricted.
  r = await login('bilal@littelangle.com', 'TeachNew123', 'teacher');
  const tAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('teacher login still works', r.status === 200 && r.body.redirectUrl === '/teacher/teacher-dashboard.html');
  r = await post(tAuth, '/api/coordinators', { ...coordBody, email: 'third@littelangle.com' });
  check('teacher creates coordinator -> 403', r.status === 403, `got ${r.status}`);
  r = await post(tAuth, '/api/students', { first_name: 'No', class: 'Class 1 A', parent_name: 'X', contact: '0300' });
  check('teacher creates student -> 403', r.status === 403, `got ${r.status}`);
  r = await login(student.student_id, 'StudentPass123', 'student');
  const sAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('student login still works', r.status === 200);
  r = await post(sAuth, '/api/coordinators', { ...coordBody, email: 'fourth@littelangle.com' });
  check('student creates coordinator -> 403', r.status === 403, `got ${r.status}`);
  r = await call('/api/coordinators/me', sAuth);
  check('student coordinator/me -> 403', r.status === 403, `got ${r.status}`);

  // Admin edit: blank password unchanged, filled resets.
  r = await put(auth, `/api/coordinators/${coord.coordinator_id}`, { salary: 85000 });
  check('admin edits coordinator (blank pw)', r.status === 200 && Number(r.body.data.coordinator.salary) === 85000);
  r = await login('fatima@littelangle.com', 'CoordNew123', 'coordinator');
  check('blank password on edit keeps old password', r.status === 200);
  r = await put(auth, `/api/coordinators/${coord.coordinator_id}`, { portal_password: 'CoordReset123' });
  check('admin edits coordinator (new pw)', r.status === 200);
  r = await login('fatima@littelangle.com', 'CoordNew123', 'coordinator');
  check('old password rejected after reset', r.status === 401);
  r = await login('fatima@littelangle.com', 'CoordReset123', 'coordinator');
  check('new password signs in + must change', r.status === 200 && r.body.user.must_change_password === true);

  // Auto-generated password returned once.
  const autoBody = { ...coordBody, first_name: 'Hina', last_name: 'Shah', email: 'hina@littelangle.com' };
  delete autoBody.portal_password;
  r = await post(auth, '/api/coordinators', autoBody);
  const coord2 = r.body.data || {};
  check('blank password auto-generated + returned once',
    r.status === 201 && typeof coord2.generated_password === 'string' && coord2.generated_password.length >= 8);
  r = await login('hina@littelangle.com', coord2.generated_password, 'coordinator');
  check('auto-generated password signs in', r.status === 200);

  // Delete removes record + login.
  r = await call(`/api/coordinators/${coord2.coordinator_id}`, { ...auth, method: 'DELETE' });
  check('admin deletes coordinator', r.status === 200);
  r = await login('hina@littelangle.com', coord2.generated_password, 'coordinator');
  check('deleted coordinator cannot sign in', r.status === 401, `got ${r.status}`);
  r = await call('/api/coordinators?limit=100', auth);
  check('list back to 1 coordinator', r.body.data.length === 1);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed) process.exit(1);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
