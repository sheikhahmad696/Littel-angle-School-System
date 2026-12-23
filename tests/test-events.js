// Local tests: events calendar backend — create/list/date-range (multi-day
// overlap), edit, delete, validation, admin-only writes.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-events';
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
  check('schema loads (events end_date/end_time/category)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE),
            ('testteacher','testteacher@example.com',$1,'teacher','Test Teacher','T001', FALSE)`, [hash]);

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
  const login = async (username, role) => {
    const r = await call('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ username, password: 'TestPass123', role }),
    });
    return { headers: { Authorization: `Bearer ${r.body.token}` } };
  };
  const auth = await login('testadmin', 'admin');
  const teacherAuth = await login('testteacher', 'teacher');
  check('admin + teacher login', !!auth.headers.Authorization && !!teacherAuth.headers.Authorization);

  // Empty list + unauthenticated
  let r = await call('/api/events', auth);
  check('empty events list', r.status === 200 && r.body.data.length === 0);
  r = await call('/api/events');
  check('unauthenticated -> 401', r.status === 401, `got ${r.status}`);

  // Create single-day + multi-day holiday
  r = await call('/api/events', {
    ...auth, method: 'POST',
    body: JSON.stringify({ title: 'Quaid Day', category: 'Holiday', event_date: '2026-12-25', location: 'School', description: 'Holiday' }),
  });
  check('create event 201', r.status === 201 && r.body.data.title === 'Quaid Day', JSON.stringify(r.body));
  const quaidId = r.body.data.event_id;

  r = await call('/api/events', {
    ...auth, method: 'POST',
    body: JSON.stringify({ title: 'Winter Break', category: 'Holiday', event_date: '2026-12-24', end_date: '2027-01-02' }),
  });
  check('create multi-day event', r.status === 201 && String(r.body.data.end_date).slice(0, 10) === '2027-01-02', JSON.stringify(r.body));
  const breakId = r.body.data.event_id;

  r = await call('/api/events', {
    ...auth, method: 'POST',
    body: JSON.stringify({ title: 'Sports Day', category: 'Sports', event_date: '2026-12-10', event_time: '09:00', end_time: '12:00' }),
  });
  check('create timed event', r.status === 201, JSON.stringify(r.body));

  // Date-range overlap: December grid includes all three; January grid
  // includes only the multi-day break (overlaps into Jan).
  r = await call('/api/events?limit=100&from=2026-11-29&to=2027-01-02', auth);
  check('december range has 3 events', r.body.data.length === 3, JSON.stringify(r.body.data.map((e) => e.title)));
  r = await call('/api/events?limit=100&from=2027-01-01&to=2027-01-31', auth);
  check('january range only multi-day overlap', r.body.data.length === 1 && r.body.data[0].title === 'Winter Break');
  r = await call('/api/events?from=not-a-date', auth);
  check('invalid range date -> 400', r.status === 400);

  // Validation
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ event_date: '2026-12-25' }) });
  check('missing title -> 400', r.status === 400);
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ title: 'X', event_date: '2026-02-30' }) });
  check('impossible date -> 400', r.status === 400);
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ title: 'X', event_date: '2026-12-25', end_date: '2026-12-24' }) });
  check('end before start -> 400', r.status === 400);
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ title: 'X', event_date: '2026-12-25', event_time: '10:00', end_time: '09:00' }) });
  check('end time before start -> 400', r.status === 400);
  r = await call('/api/events', { ...auth, method: 'POST', body: JSON.stringify({ title: 'X', event_date: '2026-12-25', category: 'Party' }) });
  check('bad category -> 400', r.status === 400);

  // Teacher can view, cannot write
  r = await call('/api/events', teacherAuth);
  check('teacher can list events', r.status === 200 && r.body.data.length === 3);
  r = await call('/api/events', { ...teacherAuth, method: 'POST', body: JSON.stringify({ title: 'Nope', event_date: '2026-12-26' }) });
  check('teacher create -> 403', r.status === 403, `got ${r.status}`);
  r = await call(`/api/events/${quaidId}`, { ...teacherAuth, method: 'DELETE' });
  check('teacher delete -> 403', r.status === 403, `got ${r.status}`);

  // Edit (partial) + edit validation against merged row
  r = await call(`/api/events/${quaidId}`, {
    ...auth, method: 'PUT', body: JSON.stringify({ title: 'Quaid-e-Azam Day', event_time: '08:00' }),
  });
  check('edit event', r.status === 200 && r.body.data.title === 'Quaid-e-Azam Day' && r.body.data.event_time === '08:00', JSON.stringify(r.body));
  r = await call(`/api/events/${breakId}`, { ...auth, method: 'PUT', body: JSON.stringify({ end_date: '2026-12-20' }) });
  check('edit end before start -> 400', r.status === 400);
  r = await call('/api/events/99999', { ...auth, method: 'PUT', body: JSON.stringify({ title: 'Ghost' }) });
  check('edit missing -> 404', r.status === 404);

  // Get one + delete
  r = await call(`/api/events/${quaidId}`, auth);
  check('get one event', r.status === 200 && r.body.data.category === 'Holiday');
  r = await call(`/api/events/${quaidId}`, { ...auth, method: 'DELETE' });
  check('delete event', r.status === 200);
  r = await call('/api/events', auth);
  check('list back to 2 after delete', r.body.data.length === 2);
  r = await call(`/api/events/${quaidId}`, { ...auth, method: 'DELETE' });
  check('delete missing -> 404', r.status === 404);

  server.close();
  console.log(`\nEvents tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
