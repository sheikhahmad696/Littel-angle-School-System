// Sofia, 2026-12-31 — three changes:
//  1. Subject Create/Edit modal has no Teacher select (admin+coordinator);
//     teacher_id is not sent, backend preserves an existing value on edit.
//  2. Assign Lecture subject dropdown shows only the selected class's
//     subjects (subjects.class_id), refreshing on class change.
//  3. Task History page (admin+coordinator): created/assigned/reassigned/
//     updated/status_changed (with teacher remarks)/deleted events with
//     actor name+role, filters, timeline, export; history survives delete;
//     existing tasks are backfilled.
// pg-mem in-memory Postgres only — the live Neon database is NOT touched.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-task-history';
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
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
function todayPKT() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(schema);
  check('schema loads (task_history table)', true);

  const hash = await bcrypt.hash('TestPass123', 10);
  await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ('testadmin','testadmin@example.com',$1,'admin','Test Admin','ADM001', FALSE),
            ('ST999','student@example.com',$1,'student','Test Student','ST999', FALSE)`, [hash]);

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
  const authOf = async (username, password) => {
    const r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    return { headers: { Authorization: `Bearer ${r.body.token}` } };
  };
  const post = (auth, p, body) => call(p, { ...auth, method: 'POST', body: JSON.stringify(body) });
  const put = (auth, p, body) => call(p, { ...auth, method: 'PUT', body: JSON.stringify(body) });
  const patch = (auth, p, body) => call(p, { ...auth, method: 'PATCH', body: JSON.stringify(body) });
  const del = (auth, p) => call(p, { ...auth, method: 'DELETE' });

  const admin = await authOf('testadmin', 'TestPass123');
  const student = await authOf('ST999', 'TestPass123');
  let r = await post(admin, '/api/coordinators', {
    first_name: 'Fatima', last_name: 'Noor', phone: '03001234567',
    email: 'fatima@littelangle.com', emergency_contact_name: 'Sister',
    emergency_contact: '03007654321', portal_password: 'CoordPass123',
  });
  check('admin creates coordinator', r.status === 201, `got ${r.status}`);
  const coord = await authOf('fatima@littelangle.com', 'CoordPass123');
  const mkTeacher = async (first, email) => {
    const rr = await post(coord, '/api/teachers', {
      first_name: first, last_name: 'Teacher', phone: '03001112223', email,
      emergency_contact_name: 'Brother', emergency_contact: '03004445556',
      portal_password: 'TeachPass123',
    });
    return rr.body.data;
  };
  const teacherA = await mkTeacher('Ayesha', 'ayesha@littelangle.com');
  const teacherB = await mkTeacher('Bilal', 'bilal@littelangle.com');
  const tA = await authOf('ayesha@littelangle.com', 'TeachPass123');
  const tB = await authOf('bilal@littelangle.com', 'TeachPass123');
  check('coordinator + two teachers ready', !!(teacherA && teacherB));

  // ---------- 1. Subject modal: no Teacher select ----------
  for (const portal of ['admin', 'coordinator']) {
    const page = read(`public/${portal}/subjects.html`);
    check(`${portal} subject modal has no Teacher select`, !page.includes('id="f_teacher_id"'));
    check(`${portal} subject save sends no teacher_id`, !page.includes("getElementById('f_teacher_id')"));
    check(`${portal} subject modal keeps Class select + class-only subtitle`,
      page.includes('id="f_class_id"') && page.includes('Which class this subject belongs to')
      && !page.includes('Which class and teacher'));
    // Sofia 2026-12-31 later the same day: teacher column/details/export
    // removed from the subjects UI too (backend value still preserved).
    check(`${portal} subject list/details/export show no teacher`,
      !page.includes('<th>Teacher</th>') && !page.includes("detailItem('Teacher'"));
  }
  r = await post(admin, '/api/classes', { class_name: 'Mont 1', grade_level: 'Mont 1' });
  const mont1 = r.body.data;
  r = await post(admin, '/api/classes', { class_name: 'Mont 2', grade_level: 'Mont 2' });
  const mont2 = r.body.data;
  check('two classes created', !!(mont1 && mont2));

  // Legacy subject WITH a teacher: editing without teacher_id preserves it.
  r = await post(admin, '/api/subjects', {
    subject_name: 'Computer', subject_code: 'CS-101', class_id: mont1.class_id, teacher_id: teacherA.teacher_id,
  });
  const computer = r.body.data;
  check('legacy subject created with teacher', r.status === 201 && computer.teacher_id === teacherA.teacher_id);
  r = await put(admin, `/api/subjects/${computer.subject_id}`, {
    subject_name: 'Computer', subject_code: 'CS-101', class_id: mont1.class_id, notes: 'Edited, no teacher sent',
  });
  check('subject edit without teacher_id preserves teacher (not wiped)',
    r.status === 200 && r.body.data.teacher_id === teacherA.teacher_id
    && r.body.data.teacher_name === 'Ayesha Teacher', JSON.stringify(r.body.data));
  // New subject created the new way: class only, no teacher.
  r = await post(coord, '/api/subjects', { subject_name: 'English', subject_code: 'ENG-1', class_id: mont1.class_id });
  check('subject created with class only, teacher empty',
    r.status === 201 && !r.body.data.teacher_id && r.body.data.class_id === mont1.class_id);
  r = await post(coord, '/api/subjects', { subject_name: 'Science', subject_code: 'SCI-2', class_id: mont2.class_id });
  check('Mont 2 subject created', r.status === 201 && r.body.data.class_id === mont2.class_id);
  r = await post(coord, '/api/subjects', { subject_name: 'Art', subject_code: 'ART-0' });
  check('unassigned-class subject created', r.status === 201 && !r.body.data.class_id);

  // ---------- 2. Assign Lecture: only selected class's subjects ----------
  for (const portal of ['admin', 'coordinator']) {
    const page = read(`public/${portal}/assign-classes.html`);
    check(`${portal} lecture subjects filtered by selected class`,
      page.includes('function subjectsForClass(classId, selectedId)')
      && page.includes("String(s.class_id || '') === String(classId)"));
    check(`${portal} class change refreshes subject dropdown (selection cleared)`,
      page.includes("fillSubjectDropdown('f_subject', '', sel.value)"));
    check(`${portal} edit prefill loads subjects for the assignment class`,
      page.includes("fillSubjectDropdown('f_subject', a ? a.subject_id : '', classId)"));
    check(`${portal} honest empty states (no class / no subjects for class)`,
      page.includes("'Select a class first'")
      && page.includes('No subjects for this class yet'));
    check(`${portal} explicit subject_id regression kept`,
      page.includes("subjects: 'subject_id'")
      && !page.includes('it.class_id || it.teacher_id || it.subject_id'));
  }
  r = await call(`/api/subjects?class_id=${mont1.class_id}&limit=100`, admin);
  check('subjects API by class returns only Mont 1 subjects',
    r.status === 200 && r.body.data.length === 2
    && r.body.data.every((s) => s.class_id === mont1.class_id),
    JSON.stringify((r.body.data || []).map((s) => s.subject_name)));

  // ---------- 3. Task History lifecycle ----------
  const tomorrow = todayPKT();
  r = await post(coord, '/api/tasks', {
    task_name: 'Check bags', assigned_teacher_id: teacherA.teacher_id,
    due_date: tomorrow, description: 'Morning check',
  });
  check('coordinator creates task', r.status === 201, `got ${r.status}`);
  const task1 = r.body.data;

  r = await call(`/api/tasks/${task1.task_id}/history`, coord);
  let events = r.body.data || [];
  check('history: created + assigned events recorded',
    r.status === 200 && events.length === 2
    && events[0].event_type === 'created' && events[1].event_type === 'assigned',
    JSON.stringify(events.map((e) => e.event_type)));
  check('history: creator name + role recorded (coordinator)',
    events[0].actor_role === 'coordinator' && /Fatima/.test(events[0].actor_name || ''));
  check('history: assigned teacher + Pending snapshot',
    events[1].teacher_name === 'Ayesha Teacher' && events[1].to_status === 'Pending'
    && events[1].task_name === 'Check bags' && !!events[1].created_at);

  // Teacher starts work with remarks, then completes with remarks.
  r = await patch(tA, `/api/tasks/${task1.task_id}/status`,
    { status: 'In Progress', remarks: 'Started after assembly' });
  check('teacher sets In Progress with remarks', r.status === 200 && r.body.data.status === 'In Progress');
  r = await patch(tA, `/api/tasks/${task1.task_id}/status`,
    { status: 'Completed', remarks: 'All bags checked' });
  check('teacher sets Completed with remarks', r.status === 200 && r.body.data.status === 'Completed');
  // Remarks-only update (same status) is recorded too.
  r = await patch(tA, `/api/tasks/${task1.task_id}/status`,
    { status: 'Completed', remarks: 'One bag left in class' });
  check('teacher remarks-only update accepted', r.status === 200);

  r = await call(`/api/tasks/${task1.task_id}/history`, admin);
  events = r.body.data || [];
  const statusEvents = events.filter((e) => e.event_type === 'status_changed');
  check('history: status changes with from/to + remarks + teacher actor',
    statusEvents.length === 2
    && statusEvents[0].from_status === 'Pending' && statusEvents[0].to_status === 'In Progress'
    && statusEvents[0].remarks === 'Started after assembly'
    && statusEvents[0].actor_role === 'teacher'
    && statusEvents[1].to_status === 'Completed' && statusEvents[1].remarks === 'All bags checked',
    JSON.stringify(statusEvents));
  check('history: remarks-only event recorded',
    events.some((e) => e.event_type === 'remarks' && e.remarks === 'One bag left in class'));

  // Manager edit + reassign.
  r = await put(admin, `/api/tasks/${task1.task_id}`, {
    task_name: 'Check bags (revised)', assigned_teacher_id: teacherB.teacher_id, due_date: tomorrow,
  });
  check('admin edits + reassigns task', r.status === 200 && r.body.data.assigned_teacher_id === teacherB.teacher_id);
  r = await call(`/api/tasks/${task1.task_id}/history`, coord);
  events = r.body.data || [];
  check('history: reassigned event from A to B by admin',
    events.some((e) => e.event_type === 'reassigned' && e.actor_role === 'admin'
      && /Ayesha Teacher/.test(e.details || '') && /Bilal Teacher/.test(e.details || '')
      && e.teacher_name === 'Bilal Teacher'));
  check('history: updated event lists changed field',
    events.some((e) => e.event_type === 'updated' && /Task name/.test(e.details || '')));

  // Delete: history survives with snapshot.
  r = await post(admin, '/api/tasks', {
    task_name: 'Temporary task', assigned_teacher_id: teacherB.teacher_id, due_date: tomorrow,
  });
  const task2 = r.body.data;
  r = await del(admin, `/api/tasks/${task2.task_id}`);
  check('admin deletes task', r.status === 200);
  r = await call(`/api/tasks/history?task_id=${task2.task_id}&order=asc`, admin);
  events = r.body.data || [];
  check('history survives task deletion (snapshot name + deleted event)',
    events.length === 3 && events[2].event_type === 'deleted'
    && events.every((e) => e.task_name === 'Temporary task'),
    JSON.stringify(events.map((e) => e.event_type)));
  r = await del(admin, `/api/tasks/${task2.task_id}`);
  check('delete missing task -> 404', r.status === 404, `got ${r.status}`);

  // Filters + stats.
  r = await call('/api/tasks/history?event_type=status_changed&status=Completed&limit=100', coord);
  check('history filter event+status', r.status === 200 && r.body.data.length === 1
    && r.body.data[0].remarks === 'All bags checked');
  r = await call(`/api/tasks/history?teacher_id=${teacherA.teacher_id}&limit=100`, admin);
  check('history filter by teacher', r.status === 200 && r.body.data.length > 0
    && r.body.data.every((e) => e.assigned_teacher_id === teacherA.teacher_id));
  r = await call('/api/tasks/history?search=bags%20checked&limit=100', admin);
  check('history search finds remarks', r.status === 200
    && r.body.data.some((e) => e.remarks === 'All bags checked'));
  r = await call(`/api/tasks/history?date_from=${todayPKT()}&date_to=${todayPKT()}&limit=100`, admin);
  check('history date filter (today PKT) includes events', r.status === 200 && r.body.data.length > 0);
  r = await call('/api/tasks/history?date_from=2020-01-01&date_to=2020-01-02&limit=100', admin);
  check('history date filter excludes old range', r.status === 200 && r.body.data.length === 0);
  r = await call('/api/tasks/history/stats', coord);
  check('history stats counts', r.status === 200 && r.body.data.created === 2
    && r.body.data.completed === 1 && r.body.data.deleted === 1
    && r.body.data.status_changed === 2 && r.body.data.total >= 9,
    JSON.stringify(r.body.data));

  // Permissions / scoping.
  r = await call('/api/tasks/history?limit=100', student);
  check('student history -> 403', r.status === 403, `got ${r.status}`);
  r = await call('/api/tasks/history?limit=100', tB);
  check('teacher B history scoped to own/acted events',
    r.status === 200 && r.body.data.length > 0
    && r.body.data.every((e) => e.assigned_teacher_id === teacherB.teacher_id
      || /Bilal/.test(e.actor_name || '')),
    JSON.stringify((r.body.data || []).map((e) => [e.event_type, e.teacher_name, e.actor_name])));
  r = await call(`/api/tasks/${task1.task_id}/history`, tA);
  check('teacher A still sees timeline of task she worked on',
    r.status === 200 && (r.body.data || []).some((e) => e.event_type === 'status_changed'));

  // Backfill: a pre-history task inserted directly gets created+assigned
  // events at its own created_at, idempotently, with no invented statuses.
  const legacy = (await db.query(
    `INSERT INTO tasks (task_name, assigned_teacher_id, due_date, status, created_by_role, created_by_name, created_at)
     VALUES ('Legacy task', $1, $2, 'Completed', 'admin', 'Test Admin', NOW() - INTERVAL '3 days')
     RETURNING task_id, created_at`, [teacherA.teacher_id, tomorrow])).rows[0];
  const { STATEMENTS } = require('../src/migrate');
  const backfill = STATEMENTS.filter((s) => s.includes('INSERT INTO task_history'));
  check('migration carries two backfill statements', backfill.length === 2);
  for (const sql of backfill) await db.query(sql);
  for (const sql of backfill) await db.query(sql); // idempotent second run
  r = await call(`/api/tasks/${legacy.task_id}/history`, admin);
  events = r.body.data || [];
  check('backfill creates created+assigned once, no invented status change',
    events.length === 2 && events[0].event_type === 'created'
    && events[1].event_type === 'assigned'
    && events.every((e) => e.actor_name === 'Test Admin' && e.actor_role === 'admin'),
    JSON.stringify(events.map((e) => e.event_type)));

  // ---------- Pages / sidebar / teacher remarks modal ----------
  for (const portal of ['admin', 'coordinator']) {
    const page = read(`public/${portal}/task-history.html`);
    check(`${portal} Task History page: stats/filters/table/timeline modal/export`,
      page.includes('id="historyTableBody"') && page.includes('id="histEventFilter"')
      && page.includes('id="histStatusFilter"') && page.includes('id="histTeacherFilter"')
      && page.includes('id="histFromDate"') && page.includes('id="taskHistoryDetailModal"')
      && page.includes('exportTaskHistory()') && page.includes('statHistTotal'));
    check(`${portal} Task History sidebar link active + guard`,
      page.includes(`nxl-link active" href="/${portal}/task-history.html"`)
      && page.includes(`guardRole(['${portal}'])`));
    const tasksPage = read(`public/${portal}/tasks.html`);
    check(`${portal} Tasks sidebar has Task History under Tasks dropdown`,
      tasksPage.includes(`href="/${portal}/task-history.html"`) && tasksPage.includes('Task History'));
  }
  const tasksJs = read('public/js/tasks.js');
  check('tasks.js loads history API + timeline + CSV export',
    tasksJs.includes("apiList('/tasks/history?'") && tasksJs.includes("'/history')")
    && tasksJs.includes("downloadCSV('task-history.csv'"));
  check('teacher status modal sends remarks with PATCH',
    tasksJs.includes('openTaskStatusModal') && tasksJs.includes('remarks: remarks || undefined'));
  const myTasks = read('public/teacher/my-tasks.html');
  check('My Tasks has status + remarks modal',
    myTasks.includes('id="taskStatusModal"') && myTasks.includes('id="taskStatusRemarks"')
    && myTasks.includes('id="taskStatusSelect"'));

  server.close();
  console.log(`test-task-history: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
