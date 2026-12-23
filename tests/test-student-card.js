// Local tests for the student ID card + QR attendance feature set.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-card-tests-only';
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

// 1x1 red JPEG-ish data URL (content does not matter, format does).
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (photo/session columns)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE)`, [hash]);

  // A legacy student with a hand-typed roll must keep it, and the first
  // auto roll must still be LA-0001.
  await db.query(
    `INSERT INTO students (name, class, roll_no, parent_name, contact)
     VALUES ('Legacy Student', '10', '804', 'P', '03000000000')`);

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

  let r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'testadmin', password: 'TestPass123', role: 'admin' }) });
  const auth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  check('admin login', r.status === 200 && !!r.body.token);

  // Create with all new inputs, no roll number sent.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Card Student', class: '10', parent_name: 'Father', contact: '03160484044',
    gender: 'Female', dob: '2012-05-01', blood_group: 'B+', session: '2026-2027',
    admission_date: '2026-04-01', mother_name: 'Mother', emergency_contact: '03001112223',
    address: 'Garden Town, Bahawalpur', photo: PHOTO,
  }) });
  check('create with new inputs -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const st = r.body.data || {};
  check('auto roll LA-0001 (legacy 804 untouched)', st.roll_no === 'LA-0001', st.roll_no);
  check('photo + session stored', st.photo === PHOTO && st.session === '2026-2027');
  check('qr_payload issued to admin', /^LAS1\.ST\d+\.LA-0001\.[0-9a-f]{32}$/.test(st.qr_payload || ''), st.qr_payload);
  const sid = st.student_id;
  const payload = st.qr_payload;

  // Next student continues the sequence; client-sent roll_no is ignored.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Second', class: '10', roll_no: 'LA-9999', parent_name: 'P', contact: '03000000001' }) });
  check('second student -> LA-0002, sent roll ignored', r.status === 201 && r.body.data.roll_no === 'LA-0002', JSON.stringify(r.body.data));
  const sid2 = r.body.data.student_id;

  // Validation errors are readable 400s, not silent failures.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Bad Photo', class: '10', parent_name: 'P', contact: '1', photo: 'data:text/html;base64,PHNjcmlwdD4=' }) });
  check('non-image photo -> 400', r.status === 400 && /photo/i.test(r.body.message), JSON.stringify(r.body));
  const bigPhoto = 'data:image/jpeg;base64,' + 'A'.repeat(800 * 1024);
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Big Photo', class: '10', parent_name: 'P', contact: '1', photo: bigPhoto }) });
  check('photo over 500 KB -> 400', r.status === 400 && /too large/i.test(r.body.message), `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Bad Session', class: '10', parent_name: 'P', contact: '1', session: '2026/27' }) });
  check('bad session format -> 400', r.status === 400, `got ${r.status}`);
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({ class: '10' }) });
  check('missing required fields -> 400 naming them', r.status === 400 && /name/.test(r.body.message), JSON.stringify(r.body));

  // Edit: profile fields update, roll number cannot be changed.
  r = await call(`/api/students/${sid}`, { ...auth, method: 'PUT', body: JSON.stringify({
    roll_no: 'LA-5555', blood_group: 'O+', session: '2027-2028' }) });
  check('edit -> 200', r.status === 200, `got ${r.status}`);
  r = await call(`/api/students/${sid}`, auth);
  check('roll unchanged after edit attempt', r.body.data.roll_no === 'LA-0001', r.body.data.roll_no);
  check('edit stored blood group + session', r.body.data.blood_group === 'O+' && r.body.data.session === '2027-2028');
  check('GET student includes photo + qr_payload', r.body.data.photo === PHOTO && !!r.body.data.qr_payload);

  // Card-token endpoint.
  r = await call(`/api/students/${sid}/card-token`, auth);
  check('card-token -> signed payload', r.status === 200 && r.body.data.qr_payload === payload, JSON.stringify(r.body));
  r = await call(`/api/students/${sid}/card-token`);
  check('card-token unauthenticated -> 401', r.status === 401, `got ${r.status}`);

  // HMAC unit checks.
  const cardToken = require('../src/cardToken');
  check('verify accepts genuine payload', !!cardToken.verify(payload));
  check('verify rejects edited roll', cardToken.verify(payload.replace('LA-0001', 'LA-0002')) === null);
  check('verify rejects garbage', cardToken.verify('hello') === null && cardToken.verify('') === null);

  // Scan: first marks present, second is already-marked, one row only.
  r = await call('/api/attendance/scan', { ...auth, method: 'POST', body: JSON.stringify({ payload }) });
  check('scan -> present', r.status === 200 && r.body.data.status === 'present' && r.body.data.already_marked === false, JSON.stringify(r.body));
  check('scan returns student for display', r.body.data.student.name === 'Card Student' && r.body.data.student.photo === PHOTO);
  const scanDate = r.body.data.date;
  r = await call('/api/attendance/scan', { ...auth, method: 'POST', body: JSON.stringify({ payload }) });
  check('second scan -> already_marked, no error', r.status === 200 && r.body.data.already_marked === true, JSON.stringify(r.body));
  r = await call(`/api/attendance/students?date=${scanDate}&student_id=${sid}`, auth);
  check('exactly one attendance row after two scans', r.body.data.length === 1 && r.body.data[0].status === 'present', JSON.stringify(r.body.data));

  // Tampered QR and unknown roll are refused; manual roll works.
  const tampered = payload.slice(0, -1) + (payload.endsWith('0') ? '1' : '0');
  r = await call('/api/attendance/scan', { ...auth, method: 'POST', body: JSON.stringify({ payload: tampered }) });
  check('tampered QR -> 400', r.status === 400, `got ${r.status}`);
  r = await call('/api/attendance/scan', { ...auth, method: 'POST', body: JSON.stringify({ payload: 'LA-9999' }) });
  check('unknown roll -> 404', r.status === 404, `got ${r.status}`);
  r = await call('/api/attendance/scan', { ...auth, method: 'POST', body: JSON.stringify({ payload: 'la-0002' }) });
  check('manual roll (lowercase) -> present', r.status === 200 && r.body.data.student.student_id === sid2, JSON.stringify(r.body));
  r = await call('/api/attendance/scan', { method: 'POST', body: JSON.stringify({ payload }) });
  check('scan unauthenticated -> 401', r.status === 401, `got ${r.status}`);

  // Student role cannot scan or mint card tokens.
  await call('/api/auth/users', { ...auth, method: 'POST', body: JSON.stringify({
    username: sid, email: 'card@student.test', password: 'StudentPass123', role: 'student', name: 'Card Student', ref_id: sid }) });
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: sid, password: 'StudentPass123' }) });
  const studentAuth = { headers: { Authorization: `Bearer ${r.body.token}` } };
  r = await call('/api/attendance/scan', { ...studentAuth, method: 'POST', body: JSON.stringify({ payload }) });
  check('student cannot scan -> 403', r.status === 403, `got ${r.status}`);
  r = await call(`/api/students/${sid}/card-token`, studentAuth);
  check('student cannot get card-token -> 403', r.status === 403, `got ${r.status}`);
  r = await call(`/api/students/${sid}`, studentAuth);
  check('student own record has no qr_payload', r.status === 200 && !r.body.data.qr_payload, JSON.stringify(Object.keys(r.body.data || {})));

  // ---- Section-wise form: name split + new fields + documents ----
  const DOC_PDF = { name: 'b-form.pdf', type: 'application/pdf', data_url: 'data:application/pdf;base64,JVBERi0xLjQK' };
  const DOC_IMG = { name: 'birth-cert.jpg', type: 'image/jpeg', data_url: PHOTO };
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Ayesha', last_name: 'Khan', class: '10', parent_name: 'Father Khan', contact: '03001234567',
    mother_name: 'Mother Khan', b_form_number: '35202-1234567-1', documents: [DOC_PDF, DOC_IMG],
    emergency_contact_name: 'Uncle', emergency_contact: '03007654321', emergency_contact_address: 'Garden Town',
    pickup_person_name: 'Driver Ali', pickup_person_contact: '03009998887', notes: 'Admin note' }) });
  check('section form create -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const sec = r.body.data || {};
  check('name combined First Last', sec.name === 'Ayesha Khan' && sec.first_name === 'Ayesha' && sec.last_name === 'Khan', JSON.stringify({ n: sec.name, f: sec.first_name, l: sec.last_name }));
  check('new fields stored', sec.b_form_number === '35202-1234567-1' && sec.emergency_contact_name === 'Uncle'
    && sec.emergency_contact_address === 'Garden Town' && sec.pickup_person_name === 'Driver Ali'
    && sec.pickup_person_contact === '03009998887' && sec.notes === 'Admin note');
  const secDocs = JSON.parse(sec.documents || '[]');
  check('documents stored as JSON (2 files)', secDocs.length === 2 && secDocs[0].name === 'b-form.pdf' && secDocs[1].type === 'image/jpeg');
  const secId = sec.student_id;

  // Edit without documents preserves them; rename via first/last recombines.
  r = await call(`/api/students/${secId}`, { ...auth, method: 'PUT', body: JSON.stringify({ first_name: 'Ayesha', last_name: 'Khan Bibi', notes: 'Updated' }) });
  check('section edit -> 200', r.status === 200, `got ${r.status}`);
  r = await call(`/api/students/${secId}`, auth);
  check('edit preserved documents', JSON.parse(r.body.data.documents || '[]').length === 2);
  check('edit recombined name', r.body.data.name === 'Ayesha Khan Bibi' && r.body.data.notes === 'Updated', r.body.data.name);

  // Replacing documents works; empty array clears them.
  r = await call(`/api/students/${secId}`, { ...auth, method: 'PUT', body: JSON.stringify({ documents: [DOC_PDF] }) });
  r = await call(`/api/students/${secId}`, auth);
  check('documents replaced (1 file)', JSON.parse(r.body.data.documents || '[]').length === 1);
  r = await call(`/api/students/${secId}`, { ...auth, method: 'PUT', body: JSON.stringify({ documents: [] }) });
  r = await call(`/api/students/${secId}`, auth);
  check('documents cleared with empty array', !r.body.data.documents);

  // Document validation: count, type, per-file size.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Many', class: '10', parent_name: 'P', contact: '1', documents: [DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF, DOC_PDF] }) });
  check('6 documents -> 400', r.status === 400 && /at most 5/.test(r.body.message), JSON.stringify(r.body));
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Bad', class: '10', parent_name: 'P', contact: '1',
    documents: [{ name: 'x.html', type: 'text/html', data_url: 'data:text/html;base64,PHNjcmlwdD4=' }] }) });
  check('non-image/PDF document -> 400', r.status === 400, `got ${r.status}`);
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    first_name: 'Big', class: '10', parent_name: 'P', contact: '1',
    documents: [{ name: 'big.pdf', type: 'application/pdf', data_url: 'data:application/pdf;base64,' + 'A'.repeat(800 * 1024) }] }) });
  check('document over 500 KB -> 400', r.status === 400 && /too large/.test(r.body.message), `got ${r.status}`);

  // Legacy name-only create still works and splits the name.
  r = await call('/api/students', { ...auth, method: 'POST', body: JSON.stringify({
    name: 'Legacy Name Student', class: '10', parent_name: 'P', contact: '1' }) });
  check('legacy name-only create splits first/last', r.status === 201 && r.body.data.first_name === 'Legacy' && r.body.data.last_name === 'Name Student', JSON.stringify(r.body.data).slice(0, 200));

  // List endpoint omits the heavy documents payload.
  r = await call('/api/students?limit=100', auth);
  check('list omits documents column', r.status === 200 && r.body.data.every((x) => !('documents' in x)));

  server.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed) process.exit(1);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
