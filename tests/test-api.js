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

  // 16. Settings endpoint removed (route deleted with the Settings pages).
  r = await call('/api/settings', auth);
  check('GET /api/settings -> 404 (removed)', r.status === 404, `got ${r.status}`);

  // 15. Fee challans: setup upsert, generation, arrears, idempotency, access.
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const nowMonth = MONTH_NAMES[new Date().getMonth()];
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({ name: 'Challan Student', class: '5A', roll_no: '2', parent_name: 'P', contact: '03000000002' }) });
  check('create challan student -> 201', r.status === 201 && r.body.data, `got ${r.status} ${JSON.stringify(r.body)}`);
  const sidB = r.body.data.student_id;
  r = await call('/api/fees/setup', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidB, tuition_fee: 8500, computer_lab_fee: 600, science_lab_fee: 500, transport_fee: 2200, transport_route: 'Route 4', exam_fee: 900 }) });
  check('fee setup upsert -> 201', r.status === 201 && r.body.data && Number(r.body.data.tuition_fee) === 8500, `got ${r.status} ${JSON.stringify(r.body)}`);
  check('extra fee heads are ignored, not stored', r.status === 201 && Number(r.body.data.computer_lab_fee) === 0 && Number(r.body.data.exam_fee) === 0, JSON.stringify(r.body.data));
  r = await call(`/api/fees/setup/${sidB}`, auth);
  check('get fee setup -> 200', r.status === 200 && Number(r.body.data.tuition_fee) === 8500, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call('/api/fees/setup', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidB, tuition_fee: 8600 }) });
  check('fee setup upsert updates', r.status === 201 && Number(r.body.data.tuition_fee) === 8600, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call('/api/fees/setup/ST999', auth);
  check('fee setup for unknown student -> 404', r.status === 404, `got ${r.status}`);
  // November challan: tuition only, 8600, no arrears yet.
  r = await call('/api/fees/generate', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidB, month: 'November', year: 2026 }) });
  check('generate Nov challan -> 201 FV-26-11-NNNN', r.status === 201 && r.body.data && /^FV-26-11-\d{4}$/.test(r.body.data.challan_no), `got ${r.status} ${JSON.stringify(r.body)}`);
  const novFee = r.body.data;
  check('Nov challan due 10th + total = tuition only', novFee && novFee.due_date && novFee.due_date.slice(0, 10) === '2026-11-10' && Number(novFee.total_amount) === 8600 && Number(novFee.arrears) === 0 && Number(novFee.tuition_fee) === 8600 && Number(novFee.computer_lab_fee) === 0 && Number(novFee.exam_fee) === 0, JSON.stringify(novFee));
  r = await call('/api/fees/generate', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidB, month: 'November', year: 2026 }) });
  check('generate same month twice -> 400', r.status === 400, `got ${r.status}`);
  r = await call(`/api/fees?student_id=${sidB}`, auth);
  check('only one Nov voucher exists', r.status === 200 && r.body.data.filter((f) => f.month === 'November').length === 1, JSON.stringify(r.body.data));
  // December challan: unpaid November (8600) counts as arrears.
  r = await call('/api/fees/generate', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidB, month: 'December', year: 2026 }) });
  check('generate Dec challan -> 201 FV-26-12-NNNN', r.status === 201 && r.body.data && /^FV-26-12-\d{4}$/.test(r.body.data.challan_no), `got ${r.status} ${JSON.stringify(r.body)}`);
  const decFee = r.body.data;
  check('Dec challan arrears = unpaid Nov, total = tuition + arrears', decFee && Number(decFee.arrears) === 8600 && Number(decFee.total_amount) === 17200 && decFee.due_date.slice(0, 10) === '2026-12-10', JSON.stringify(decFee));
  r = await call(`/api/fees/${decFee.fee_id}/challan`, auth);
  check('challan endpoint -> after-due total + roll no', r.status === 200 && r.body.data && Number(r.body.data.after_due_total) === 17500 && r.body.data.student.roll_no === '2', `got ${r.status} ${JSON.stringify(r.body)}`);
  // A second student + student logins, to test challan access control.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({ name: 'Second Student', class: '5A', roll_no: '3', parent_name: 'P', contact: '03000000003' }) });
  const sidC = r.body.data.student_id;
  await call('/api/fees/setup', { ...auth, method: 'POST', body: JSON.stringify({ student_id: sidC, tuition_fee: 5000 }) });
  for (const [sid, em] of [[sidB, 'b@student.test'], [sidC, 'c@student.test']]) {
    await call('/api/auth/users', { ...auth, method: 'POST', body: JSON.stringify({ username: sid, email: em, password: 'StudentPass123', role: 'student', name: 'S', ref_id: sid }) });
  }
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: sidB, password: 'StudentPass123' }) });
  check('student B login works', r.status === 200 && !!r.body.token, `got ${r.status}`);
  const authB = { headers: { Authorization: `Bearer ${r.body.token}` } };
  r = await call(`/api/fees/${decFee.fee_id}/challan`, authB);
  check('student can open own challan', r.status === 200, `got ${r.status}`);
  r = await call('/api/fees/generate-monthly', { method: 'POST' });
  check('unauthenticated generate-monthly -> 401', r.status === 401, `got ${r.status}`);
  r = await call('/api/fees/generate-monthly', { ...authB, method: 'POST' });
  check('student cannot run generate-monthly -> 403', r.status === 403, `got ${r.status}`);
  r = await call('/api/fees/generate-monthly', { ...auth, method: 'POST' });
  check('generate-monthly -> 200, creates for setup students', r.status === 200 && r.body.data && r.body.data.generated >= 1, `got ${r.status} ${JSON.stringify(r.body)}`);
  const gen1 = r.body.data;
  check('generate-monthly created current-month challan for student C', gen1.created.some((f) => f.student_id === sidC), JSON.stringify(gen1.created));
  r = await call('/api/fees/generate-monthly', { ...auth, method: 'POST' });
  check('generate-monthly is idempotent (second run generates 0)', r.status === 200 && r.body.data.generated === 0, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call(`/api/fees?student_id=${sidC}`, auth);
  check('student C has exactly one current-month voucher', r.status === 200 && r.body.data.filter((f) => f.month === nowMonth).length === 1, JSON.stringify(r.body.data));
  const cCur = r.body.data.find((f) => f.month === nowMonth);
  if (cCur) {
    r = await call(`/api/fees/${cCur.fee_id}/challan`, authB);
    check('student cannot open another student challan -> 403', r.status === 403, `got ${r.status}`);
  } else {
    check('student cannot open another student challan -> 403', false, 'no current-month voucher for C to test with');
  }
  await call(`/api/students/${sidB}`, { ...auth, method: 'DELETE' });
  await call(`/api/students/${sidC}`, { ...auth, method: 'DELETE' });

  // 16. Extended Add New Student fields, profile picture, multi-document upload.
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const tinyPdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%test\n').toString('base64');
  const tinyTxt = 'data:text/plain;base64,' + Buffer.from('Transfer certificate').toString('base64');

  // Invalid B-form rejected
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Bad', last_name: 'Form', class: '6A', roll_no: '99',
    parent_name: 'Father', contact: '03001112222', b_form_number: 'INVALID!!'
  }) });
  check('invalid b_form_number -> 400', r.status === 400, `got ${r.status}`);

  // Invalid profile picture rejected
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Bad', last_name: 'Pic', class: '6A', roll_no: '98',
    parent_name: 'Father', contact: '03001112222', profile_picture: 'data:text/plain;base64,aGVsbG8='
  }) });
  check('invalid profile picture mime -> 400', r.status === 400, `got ${r.status}`);

  // Full create with all sections A, B, C, D
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Ayesha',
    last_name: 'Khan',
    class: '6A',
    roll_no: '10',
    parent_name: 'Muhammad Khan',
    mother_name: 'Fatima Khan',
    contact: '03001234567',
    email: 'ayesha@example.com',
    address: 'House 12, Street 4, Lahore',
    b_form_number: '35202-1234567-2',
    profile_picture: tinyPng,
    emergency_contact_name: 'Tariq Khan',
    emergency_contact: '03217654321',
    emergency_contact_address: 'House 5, Gulberg, Lahore',
    pickup_person_name: 'Imran Ahmed',
    pickup_person_contact: '03339876543',
    tuition_fee: 9500,
    status: 'active',
    notes: 'Allergic to peanuts',
  }) });
  check('create full student -> 201 + auto-synced name',
    r.status === 201 && r.body.data && r.body.data.name === 'Ayesha Khan' && r.body.data.b_form_number === '35202-1234567-2' && r.body.data.pickup_person_name === 'Imran Ahmed',
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const sidFull = r.body.data && r.body.data.student_id;

  // Upload multiple documents at once
  r = await call(`/api/students/${sidFull}/documents`, { ...auth, method: 'POST', body: JSON.stringify({
    documents: [
      { file_name: 'b-form.pdf', mime_type: 'application/pdf', file_data: tinyPdf },
      { file_name: 'tc.txt', mime_type: 'text/plain', file_data: tinyTxt },
    ]
  }) });
  check('upload multiple documents -> 201 with 2 docs',
    r.status === 201 && Array.isArray(r.body.data) && r.body.data.length === 2,
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const doc1Id = r.body.data && r.body.data[0] && r.body.data[0].document_id;

  // Unsupported doc type rejected
  r = await call(`/api/students/${sidFull}/documents`, { ...auth, method: 'POST', body: JSON.stringify({
    file_name: 'bad.exe', mime_type: 'application/x-msdownload', file_data: 'data:application/x-msdownload;base64,TVqQ'
  }) });
  check('unsupported document mime -> 400', r.status === 400, `got ${r.status}`);

  // List omits profile_picture blob, exposes has_profile_picture, doc_count, tuition_fee
  r = await call('/api/students?search=35202-1234567-2', auth);
  const listed = r.body.data && r.body.data[0];
  check('search by b_form_number + list excludes blob',
    r.status === 200 && listed && listed.student_id === sidFull && listed.profile_picture === undefined && listed.has_profile_picture === true && listed.doc_count === 2 && Number(listed.tuition_fee) === 9500,
    JSON.stringify(r.body.data));

  // Single get returns full fields + docs metadata (no file_data)
  r = await call(`/api/students/${sidFull}`, auth);
  const full = r.body.data;
  check('get full student returns all fields + docs meta',
    r.status === 200 && full.mother_name === 'Fatima Khan' && full.emergency_contact_name === 'Tariq Khan' && full.notes === 'Allergic to peanuts' && full.profile_picture === tinyPng && Array.isArray(full.documents) && full.documents.length === 2 && full.documents[0].file_data === undefined,
    JSON.stringify(full && { ...full, profile_picture: '[omitted]' }));

  // Photo binary endpoint
  const photoRes = await fetch(`${base}/api/students/${sidFull}/photo`, { headers: { Authorization: `Bearer ${token}` } });
  check('GET /students/:id/photo returns image/png',
    photoRes.status === 200 && (photoRes.headers.get('content-type') || '').includes('image/png'),
    `got ${photoRes.status} ${photoRes.headers.get('content-type')}`);

  // Document download endpoint
  const dlRes = await fetch(`${base}/api/students/${sidFull}/documents/${doc1Id}?download=1`, { headers: { Authorization: `Bearer ${token}` } });
  check('GET /students/:id/documents/:docId?download=1 returns attachment',
    dlRes.status === 200 && (dlRes.headers.get('content-disposition') || '').includes('b-form.pdf'),
    `got ${dlRes.status} ${dlRes.headers.get('content-disposition')}`);

  // Update first/last name syncs name & profile_picture: null clears photo
  r = await call(`/api/students/${sidFull}`, { ...auth, method: 'PUT', body: JSON.stringify({
    first_name: 'Aisha', last_name: 'Malik', profile_picture: null, notes: 'Updated note'
  }) });
  check('update student extended fields -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await call(`/api/students/${sidFull}`, auth);
  check('updated name synced + photo cleared',
    r.status === 200 && r.body.data.name === 'Aisha Malik' && r.body.data.profile_picture === null && r.body.data.notes === 'Updated note',
    JSON.stringify(r.body.data && { name: r.body.data.name, pic: r.body.data.profile_picture, notes: r.body.data.notes }));

  // Delete one document
  r = await call(`/api/students/${sidFull}/documents/${doc1Id}`, { ...auth, method: 'DELETE' });
  check('delete document -> 200', r.status === 200, `got ${r.status}`);
  r = await call(`/api/students/${sidFull}/documents`, auth);
  check('documents list now has 1 doc', r.status === 200 && r.body.data.length === 1, JSON.stringify(r.body.data));

  // Cleanup student (cascades remaining docs)
  r = await call(`/api/students/${sidFull}`, { ...auth, method: 'DELETE' });
  check('delete full student -> 200', r.status === 200, `got ${r.status}`);

  // 14. Public registration is disabled.
  r = await call('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'x', email: 'x@example.com', password: 'TestPass123' }) });
  check('public register -> 403', r.status === 403, `got ${r.status}`);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed) process.exit(1);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
