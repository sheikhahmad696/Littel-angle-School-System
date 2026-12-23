// Local tests for the section-wise Teacher form (Personal / Education /
// Emergency / Admin), teacher list aggregates and password handling.
// (Role field removed from the modal: create defaults to teacher portal,
// edit without role preserves existing role; API still accepts role.)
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
  check('schema loads (teacher section columns)', true);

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

  let r = await login('testadmin', 'TestPass123', 'admin');
  const auth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('admin login', r.status === 200 && !!r.body.token);

  const baseTeacher = {
    first_name: 'Ayesha', last_name: 'Khan', guardian_name: 'M. Khan', gender: 'Female',
    phone: '03001234567', email: 'ayesha@littelangle.com', address: 'Garden Town, Bahawalpur',
    cnic: '35202-1234567-8', photo: PHOTO, qualification: 'M.Sc. Mathematics',
    specialization: 'Algebra', documents: [DOC_PDF],
    emergency_contact_name: 'Brother', emergency_contact: '03007654321',
    emergency_contact_address: 'Bahawalpur', department: 'Mathematics',
    joining_date: '2026-04-01', salary: 60000, status: 'active', role: 'coordinator',
    notes: 'Class incharge', portal_password: 'TeachPass123',
  };

  // Create with all section fields + typed portal password.
  r = await call('/api/teachers', { ...auth, method: 'POST', body: JSON.stringify(baseTeacher) });
  check('create section-wise teacher -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const t = r.body.data || {};
  check('name combined First Last', t.name === 'Ayesha Khan' && t.first_name === 'Ayesha' && t.last_name === 'Khan');
  check('new fields stored', t.guardian_name === 'M. Khan' && t.cnic === '35202-1234567-8'
    && t.photo === PHOTO && t.role === 'coordinator' && t.notes === 'Class incharge'
    && t.emergency_contact_name === 'Brother');
  check('documents stored as JSON', typeof t.documents === 'string' && JSON.parse(t.documents)[0].name === 'degree.pdf');
  check('typed password not echoed back', !('generated_password' in t) && !('portal_password' in t));

  // Coordinator signs in to the teacher portal with email username.
  r = await login('ayesha@littelangle.com', 'TeachPass123', 'teacher');
  check('coordinator login -> teacher portal', r.status === 200 && r.body.redirectUrl === '/teacher/teacher-dashboard.html',
    `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  check('must change password on first sign-in', r.body.user && r.body.user.must_change_password === true);

  // Emergency name/number required on create.
  const noEmergency = { ...baseTeacher, email: 'noemg@littelangle.com', emergency_contact_name: '', emergency_contact: '' };
  r = await call('/api/teachers', { ...auth, method: 'POST', body: JSON.stringify(noEmergency) });
  check('missing emergency contact -> 400', r.status === 400 && /emergency/i.test(r.body.message), JSON.stringify(r.body));

  // Blank portal password auto-generates and is returned once.
  const autoPw = { ...baseTeacher, first_name: 'Bilal', last_name: 'Ahmed', email: 'bilal@littelangle.com' };
  delete autoPw.portal_password;
  delete autoPw.role; // modal no longer sends role
  r = await call('/api/teachers', { ...auth, method: 'POST', body: JSON.stringify(autoPw) });
  const t2 = r.body.data || {};
  check('create without role defaults to teacher', t2.role === 'teacher', JSON.stringify(t2).slice(0, 200));
  check('blank password auto-generated + returned once', r.status === 201 && typeof t2.generated_password === 'string' && t2.generated_password.length >= 8,
    JSON.stringify(r.body).slice(0, 200));
  r = await login('bilal@littelangle.com', t2.generated_password, 'teacher');
  check('auto-generated password signs in', r.status === 200);

  // Duplicate email login rejected, no half-created teacher left behind.
  r = await call('/api/teachers', { ...auth, method: 'POST', body: JSON.stringify({ ...baseTeacher, first_name: 'Copy' }) });
  check('duplicate email -> 400', r.status === 400, `got ${r.status}`);
  r = await call('/api/teachers?limit=100', auth);
  check('list has exactly 2 teachers, omits documents, keeps photo',
    r.status === 200 && r.body.data.length === 2
    && r.body.data.every((x) => !('documents' in x))
    && r.body.data.some((x) => x.photo === PHOTO));
  check('list aggregates present (subjects/classes/attendance)',
    r.body.data.every((x) => Array.isArray(x.subjects) && Array.isArray(x.classes) && 'attendance_percent' in x));

  // Real subjects/classes/attendance show in the list.
  await db.query(`INSERT INTO classes (class_name, class_teacher_id) VALUES ('10', $1)`, [t.teacher_id]);
  const cls = await db.query(`SELECT class_id FROM classes WHERE class_name = '10'`);
  await db.query(`INSERT INTO subjects (subject_name, subject_code, class_id, teacher_id) VALUES ('Mathematics','MATH-10',$1,$2)`,
    [cls.rows[0].class_id, t.teacher_id]);
  await db.query(`INSERT INTO attendance (type, ref_id, name, date, status) VALUES
    ('teacher', $1, 'Ayesha Khan', '2026-12-01', 'present'),
    ('teacher', $1, 'Ayesha Khan', '2026-12-02', 'present'),
    ('teacher', $1, 'Ayesha Khan', '2026-12-03', 'absent')`, ['T' + t.teacher_id]);
  r = await call('/api/teachers?limit=100', auth);
  const listed = r.body.data.find((x) => x.teacher_id === t.teacher_id) || {};
  check('list shows real subject + class + 67% attendance',
    (listed.subjects || []).includes('Mathematics') && (listed.classes || []).includes('10')
    && listed.attendance_percent === 67, JSON.stringify({s:listed.subjects,c:listed.classes,a:listed.attendance_percent}));

  // Edit: rename recombines, documents/photo/password preserved when untouched.
  r = await call(`/api/teachers/${t.teacher_id}`, { ...auth, method: 'PUT',
    body: JSON.stringify({ first_name: 'Ayesha', last_name: 'Khanum', salary: 65000 }) });
  check('edit -> 200', r.status === 200, JSON.stringify(r.body).slice(0, 200));
  r = await call(`/api/teachers/${t.teacher_id}`, auth);
  check('rename recombines + documents/photo preserved',
    r.body.data.name === 'Ayesha Khanum' && !!r.body.data.documents && r.body.data.photo === PHOTO
    && Number(r.body.data.salary) === 65000);
  r = await login('ayesha@littelangle.com', 'TeachPass123', 'teacher');
  check('blank password on edit keeps old password', r.status === 200);

  // Edit with new password resets the login.
  r = await call(`/api/teachers/${t.teacher_id}`, { ...auth, method: 'PUT',
    body: JSON.stringify({ portal_password: 'NewTeach456' }) });
  check('edit with password -> 200', r.status === 200);
  r = await login('ayesha@littelangle.com', 'TeachPass123', 'teacher');
  check('old password rejected after reset', r.status === 401);
  r = await login('ayesha@littelangle.com', 'NewTeach456', 'teacher');
  check('new password signs in', r.status === 200);

  // Role change to Admin moves the login to the admin portal.
  r = await call(`/api/teachers/${t.teacher_id}`, { ...auth, method: 'PUT', body: JSON.stringify({ role: 'admin' }) });
  check('role -> admin edit ok', r.status === 200);
  r = await login('ayesha@littelangle.com', 'NewTeach456', 'admin');
  check('admin role login -> admin portal', r.status === 200 && r.body.redirectUrl === '/admin/admin-dashboard.html');

  // Edit without role (modal no longer sends it) preserves existing admin role.
  r = await call(`/api/teachers/${t.teacher_id}`, { ...auth, method: 'PUT', body: JSON.stringify({ salary: 66000 }) });
  check('edit without role -> 200', r.status === 200, JSON.stringify(r.body).slice(0, 200));
  r = await call(`/api/teachers/${t.teacher_id}`, auth);
  check('edit without role preserves admin role', r.body.data.role === 'admin', JSON.stringify(r.body.data).slice(0, 200));
  r = await login('ayesha@littelangle.com', 'NewTeach456', 'admin');
  check('preserved admin login still -> admin portal', r.status === 200 && r.body.redirectUrl === '/admin/admin-dashboard.html');

  // Last-admin guard: remove the seed admin, then demotion must be blocked.
  await db.query(`DELETE FROM users WHERE username = 'testadmin'`);
  // Re-authenticate as the teacher-admin for the demotion attempt.
  const adminAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  r = await call(`/api/teachers/${t.teacher_id}`, { ...adminAuth, method: 'PUT', body: JSON.stringify({ role: 'teacher' }) });
  check('demoting only admin blocked', r.status === 400 && /only admin/i.test(r.body.message), JSON.stringify(r.body));
  r = await call(`/api/teachers/${t.teacher_id}`, { ...adminAuth, method: 'DELETE' });
  check('deleting only-admin teacher blocked', r.status === 400 && /only admin/i.test(r.body.message), JSON.stringify(r.body));

  // Document validation: count + type.
  const manyDocs = { ...baseTeacher, email: 'many@littelangle.com', documents: [DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF] };
  r = await call('/api/teachers', { ...adminAuth, method: 'POST', body: JSON.stringify(manyDocs) });
  check('6 documents -> 400', r.status === 400 && /at most 5/.test(r.body.message), JSON.stringify(r.body));
  const badDoc = { ...baseTeacher, email: 'bad@littelangle.com',
    documents: [{ name: 'x.html', type: 'text/html', data_url: 'data:text/html;base64,PHNjcmlwdD4=' }] };
  r = await call('/api/teachers', { ...adminAuth, method: 'POST', body: JSON.stringify(badDoc) });
  check('non-image/PDF document -> 400', r.status === 400, `got ${r.status}`);

  // Status toggle path (list toggle icon) + invalid role.
  r = await call(`/api/teachers/${t2.teacher_id}`, { ...adminAuth, method: 'PUT', body: JSON.stringify({ status: 'inactive' }) });
  check('status toggle to inactive ok', r.status === 200 && r.body.data.teacher.status === 'inactive');
  r = await call(`/api/teachers/${t2.teacher_id}`, { ...adminAuth, method: 'PUT', body: JSON.stringify({ role: 'principal' }) });
  check('invalid role -> 400', r.status === 400, `got ${r.status}`);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed) process.exit(1);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
