// Tasks (Sofia, 2026-12-24): coordinator (or admin) creates tasks and
// assigns them TO TEACHERS; the teacher owns the status (Pending on
// create, then In Progress / Completed from My Tasks) and managers only
// see it. Students have no access.
// Task History (Sofia, 2026-12-31): every create / assign / reassign /
// edit / status change (with the teacher's optional remarks) / delete is
// recorded in task_history with actor name + role, so admin/coordinator
// can see the full timeline. History rows snapshot the task + teacher
// names (no FK), so they survive task deletion.
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams } = require('../utils');
const { todayKarachi, normalizeDate, resolveTeacherId } = require('../attendanceAssignment');
const { notifyTeacher, notifyUsers } = require('../notifications');

const router = express.Router();
router.use(verifyToken);

const STATUSES = ['Pending', 'In Progress', 'Completed'];
const MANAGERS = checkRole('admin', 'coordinator');

function present(row) {
  if (!row) return row;
  const due = normalizeDate(row.due_date);
  return {
    ...row,
    due_date: due,
    is_overdue: !!due && due < todayKarachi() && row.status !== 'Completed',
  };
}

const SELECT_TASK = `
  SELECT tk.task_id, tk.task_name, tk.assigned_teacher_id, tk.due_date,
         tk.description, tk.status, tk.created_by, tk.created_by_role,
         tk.created_by_name, tk.created_at, tk.updated_at,
         t.name AS teacher_name, t.email AS teacher_email,
         t.specialization AS teacher_specialization, t.photo AS teacher_photo
    FROM tasks tk
    JOIN teachers t ON t.teacher_id = tk.assigned_teacher_id`;

async function teacherExists(id) {
  const { rows } = await db.query('SELECT teacher_id FROM teachers WHERE teacher_id = $1', [id]);
  return !!rows[0];
}

const HISTORY_EVENTS = ['created', 'assigned', 'reassigned', 'updated', 'status_changed', 'remarks', 'deleted'];

function cleanRemarks(v) {
  if (v === undefined || v === null) return null;
  const text = String(v).trim();
  return text ? text.slice(0, 1000) : null;
}

async function teacherName(id) {
  if (!id) return null;
  const { rows } = await db.query('SELECT name FROM teachers WHERE teacher_id = $1', [id]);
  return rows[0] ? rows[0].name : null;
}

// One task_history row per event. `task` may be a SELECT_TASK row (has
// teacher_name) or a raw tasks row (name looked up / passed explicitly).
async function recordHistory({ task, teacherName: nameOverride, eventType, actor,
                               fromStatus, toStatus, remarks, details }) {
  const assignedTeacherId = task.assigned_teacher_id || null;
  const name = nameOverride !== undefined ? nameOverride
    : (task.teacher_name || await teacherName(assignedTeacherId));
  await db.query(
    `INSERT INTO task_history (task_id, task_name, assigned_teacher_id, teacher_name,
        event_type, actor_id, actor_name, actor_role, from_status, to_status, remarks, details)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [task.task_id, task.task_name, assignedTeacherId, name, eventType,
     actor ? actor.id : null, actor ? (actor.name || null) : null,
     actor ? actor.role : null, fromStatus || null, toStatus || null,
     cleanRemarks(remarks), details || null]
  );
}

function validateTask(b, { creating }) {
  if (creating || b.task_name !== undefined) {
    if (!b.task_name || !String(b.task_name).trim()) return 'Task Name is required.';
  }
  const teacherId = b.assigned_teacher_id ?? b.teacher_id;
  if (creating || teacherId !== undefined) {
    if (!teacherId || Number.isNaN(parseInt(teacherId, 10))) return 'Assigned To (teacher) is required.';
  }
  if (creating || b.due_date !== undefined) {
    if (!normalizeDate(b.due_date)) return 'A valid Due Date is required.';
  }
  // Status is teacher-owned: any status sent by a manager on create/edit
  // is ignored (create forces Pending, edit preserves the current value).
  return null;
}

// List: admin/coordinator see all (filters teacher/status/search/due);
// a teacher sees only tasks assigned to them. Students: 403.
router.get('/', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId) return res.json({ success: true, data: [], pagination: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: limit } });
    params.push(teacherId); where.push(`tk.assigned_teacher_id = $${params.length}`);
  } else if (req.query.teacher_id || req.query.assigned_teacher_id) {
    params.push(parseInt(req.query.teacher_id || req.query.assigned_teacher_id, 10));
    where.push(`tk.assigned_teacher_id = $${params.length}`);
  }
  if (req.query.status) { params.push(req.query.status); where.push(`tk.status = $${params.length}`); }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(tk.task_name ILIKE $${params.length} OR tk.description ILIKE $${params.length} OR t.name ILIKE $${params.length})`);
  }
  const dueDate = normalizeDate(req.query.due_date);
  if (dueDate) { params.push(dueDate); where.push(`tk.due_date = $${params.length}`); }
  const dueBefore = normalizeDate(req.query.due_before);
  if (dueBefore) { params.push(dueBefore); where.push(`tk.due_date <= $${params.length}`); }
  const dueAfter = normalizeDate(req.query.due_after);
  if (dueAfter) { params.push(dueAfter); where.push(`tk.due_date >= $${params.length}`); }
  if (req.query.overdue === '1' || req.query.overdue === 'true') {
    params.push(todayKarachi());
    where.push(`tk.due_date < $${params.length} AND tk.status <> 'Completed'`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(
    `SELECT COUNT(*)::int AS total FROM tasks tk JOIN teachers t ON t.teacher_id = tk.assigned_teacher_id ${w}`, params
  );
  const { rows } = await db.query(
    `${SELECT_TASK} ${w}
      ORDER BY CASE WHEN tk.status = 'Completed' THEN 1 ELSE 0 END, tk.due_date ASC, tk.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return res.json({
    success: true,
    data: rows.map(present),
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

// Stat cards. Teachers get counts for their own tasks only.
router.get('/stats', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const params = [todayKarachi()];
  let scope = '';
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId) return ok(res, { total: 0, pending: 0, in_progress: 0, completed: 0, overdue: 0 });
    params.push(teacherId);
    scope = `WHERE assigned_teacher_id = $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
       COALESCE(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0)::int AS pending,
       COALESCE(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0)::int AS in_progress,
       COALESCE(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0)::int AS completed,
       COALESCE(SUM(CASE WHEN due_date < $1 AND status <> 'Completed' THEN 1 ELSE 0 END), 0)::int AS overdue
     FROM tasks ${scope}`,
    params
  );
  return ok(res, rows[0]);
}));


// ---- Task History ----
// Admin/coordinator see every event; a teacher sees only events for
// tasks assigned to them (snapshot) or actions they took themselves.
// Students: 403. Filters: task_id, teacher_id, status (to_status),
// event_type, actor_role, search, date_from/date_to (Asia/Karachi days),
// order=asc for a single task's timeline (default newest first).
async function historyWhere(req) {
  const where = [];
  const params = [];
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId) { where.push('FALSE'); }
    else {
      params.push(teacherId, req.user.id);
      where.push(`(h.assigned_teacher_id = $${params.length - 1} OR h.actor_id = $${params.length})`);
    }
  } else if (req.query.teacher_id || req.query.assigned_teacher_id) {
    params.push(parseInt(req.query.teacher_id || req.query.assigned_teacher_id, 10) || 0);
    where.push(`h.assigned_teacher_id = $${params.length}`);
  }
  if (req.query.task_id) {
    params.push(parseInt(req.query.task_id, 10) || 0);
    where.push(`h.task_id = $${params.length}`);
  }
  const eventType = req.query.event_type || req.query.event;
  if (eventType) { params.push(eventType); where.push(`h.event_type = $${params.length}`); }
  if (req.query.status) { params.push(req.query.status); where.push(`h.to_status = $${params.length}`); }
  if (req.query.actor_role) { params.push(req.query.actor_role); where.push(`h.actor_role = $${params.length}`); }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(h.task_name ILIKE $${params.length} OR h.teacher_name ILIKE $${params.length}
                 OR h.actor_name ILIKE $${params.length} OR h.remarks ILIKE $${params.length}
                 OR h.details ILIKE $${params.length})`);
  }
  const from = normalizeDate(req.query.date_from || req.query.from);
  if (from) { params.push(`${from} 00:00:00+05`); where.push(`h.created_at >= $${params.length}`); }
  const to = normalizeDate(req.query.date_to || req.query.to);
  if (to) {
    const next = new Date(`${to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    params.push(`${next.toISOString().slice(0, 10)} 00:00:00+05`);
    where.push(`h.created_at < $${params.length}`);
  }
  return { where, params };
}

router.get('/history/stats', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { where, params } = await historyWhere(req);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
       COALESCE(SUM(CASE WHEN h.event_type = 'created' THEN 1 ELSE 0 END), 0)::int AS created,
       COALESCE(SUM(CASE WHEN h.event_type IN ('assigned','reassigned') THEN 1 ELSE 0 END), 0)::int AS assigned,
       COALESCE(SUM(CASE WHEN h.event_type = 'status_changed' THEN 1 ELSE 0 END), 0)::int AS status_changed,
       COALESCE(SUM(CASE WHEN h.event_type = 'status_changed' AND h.to_status = 'Completed' THEN 1 ELSE 0 END), 0)::int AS completed,
       COALESCE(SUM(CASE WHEN h.event_type = 'deleted' THEN 1 ELSE 0 END), 0)::int AS deleted
     FROM task_history h ${w}`,
    params
  );
  return ok(res, rows[0]);
}));

router.get('/history', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const { where, params } = await historyWhere(req);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM task_history h ${w}`, params);
  const dir = req.query.order === 'asc' ? 'ASC' : 'DESC';
  const { rows } = await db.query(
    `SELECT h.* FROM task_history h ${w}
      ORDER BY h.created_at ${dir}, h.history_id ${dir}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return res.json({
    success: true,
    data: rows,
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

// Full timeline for one task (oldest first), same scoping as /history.
router.get('/:id/history', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  req.query.task_id = req.params.id;
  const { where, params } = await historyWhere(req);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await db.query(
    `SELECT h.* FROM task_history h ${w} ORDER BY h.created_at ASC, h.history_id ASC LIMIT 500`,
    params
  );
  return ok(res, rows);
}));

router.get('/:id', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { rows } = await db.query(`${SELECT_TASK} WHERE tk.task_id = $1`, [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Task not found.');
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId || rows[0].assigned_teacher_id !== teacherId) {
      return fail(res, 403, 'You can only view tasks assigned to you.');
    }
  }
  return ok(res, present(rows[0]));
}));

router.post('/', MANAGERS, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const invalid = validateTask(b, { creating: true });
  if (invalid) return fail(res, 400, invalid);
  const teacherId = parseInt(b.assigned_teacher_id ?? b.teacher_id, 10);
  if (!(await teacherExists(teacherId))) return fail(res, 400, 'That teacher does not exist.');
  const { rows } = await db.query(
    `INSERT INTO tasks (task_name, assigned_teacher_id, due_date, description, status,
                        created_by, created_by_role, created_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING task_id`,
    [String(b.task_name).trim(), teacherId, normalizeDate(b.due_date),
     b.description ? String(b.description).trim() : null,
     'Pending', req.user.id, req.user.role, req.user.name || null]
  );
  const created = await db.query(`${SELECT_TASK} WHERE tk.task_id = $1`, [rows[0].task_id]);
  await recordHistory({
    task: created.rows[0], eventType: 'created', actor: req.user,
    toStatus: 'Pending', remarks: b.remarks, details: 'Task created',
  });
  await recordHistory({
    task: created.rows[0], eventType: 'assigned', actor: req.user,
    toStatus: 'Pending',
    details: created.rows[0].teacher_name ? `Assigned to ${created.rows[0].teacher_name}` : 'Task assigned',
  });
  await notifyTeacher(teacherId, {
    type: 'task_assigned', icon: 'fa-list-check',
    title: `New task assigned: ${created.rows[0].task_name}`,
    message: `Due ${normalizeDate(created.rows[0].due_date)}.${created.rows[0].description ? ' ' + created.rows[0].description : ''}`,
    url: '/teacher/my-tasks.html', entityType: 'task', entityId: rows[0].task_id,
    dedupeKey: `task-assigned-${rows[0].task_id}`,
  });
  return res.status(201).json({ success: true, message: 'Task created successfully.', data: present(created.rows[0]) });
}));

router.put('/:id', MANAGERS, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const invalid = validateTask(b, { creating: false });
  if (invalid) return fail(res, 400, invalid);
  const { rows: existing } = await db.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.id]);
  if (!existing[0]) return fail(res, 404, 'Task not found.');
  const teacherId = b.assigned_teacher_id ?? b.teacher_id;
  if (teacherId !== undefined && !(await teacherExists(parseInt(teacherId, 10)))) {
    return fail(res, 400, 'That teacher does not exist.');
  }
  await db.query(
    `UPDATE tasks SET
       task_name = COALESCE($1, task_name),
       assigned_teacher_id = COALESCE($2, assigned_teacher_id),
       due_date = COALESCE($3, due_date),
       description = $4,
       updated_at = NOW()
     WHERE task_id = $5`,
    [b.task_name !== undefined ? String(b.task_name).trim() : null,
     teacherId !== undefined ? parseInt(teacherId, 10) : null,
     b.due_date !== undefined ? normalizeDate(b.due_date) : null,
     b.description !== undefined ? (b.description ? String(b.description).trim() : null) : existing[0].description,
     req.params.id]
  );
  const { rows } = await db.query(`${SELECT_TASK} WHERE tk.task_id = $1`, [req.params.id]);
  const reassigned = teacherId !== undefined
    && parseInt(teacherId, 10) !== existing[0].assigned_teacher_id;
  if (reassigned) {
    const fromName = await teacherName(existing[0].assigned_teacher_id);
    await recordHistory({
      task: rows[0], eventType: 'reassigned', actor: req.user,
      fromStatus: existing[0].status, toStatus: rows[0].status, remarks: b.remarks,
      details: `Reassigned${fromName ? ` from ${fromName}` : ''}${rows[0].teacher_name ? ` to ${rows[0].teacher_name}` : ''}`,
    });
  }
  const changedFields = [];
  if (b.task_name !== undefined && String(b.task_name).trim() !== existing[0].task_name) changedFields.push('Task name');
  if (b.due_date !== undefined && normalizeDate(b.due_date) !== normalizeDate(existing[0].due_date)) changedFields.push('Due date');
  if (b.description !== undefined
      && (b.description ? String(b.description).trim() : null) !== (existing[0].description || null)) {
    changedFields.push('Description');
  }
  if (changedFields.length || (!reassigned && cleanRemarks(b.remarks))) {
    await recordHistory({
      task: rows[0], eventType: 'updated', actor: req.user,
      fromStatus: existing[0].status, toStatus: rows[0].status, remarks: b.remarks,
      details: changedFields.length ? `Updated: ${changedFields.join(', ')}` : 'Task updated',
    });
  }
  if (reassigned) {
    await notifyTeacher(parseInt(teacherId, 10), {
      type: 'task_assigned', icon: 'fa-list-check',
      title: `Task assigned to you: ${rows[0].task_name}`,
      message: `Due ${normalizeDate(rows[0].due_date)}.`,
      url: '/teacher/my-tasks.html', entityType: 'task', entityId: req.params.id,
      dedupeKey: `task-reassigned-${req.params.id}-${teacherId}-${Date.now()}`,
    });
  }
  return ok(res, present(rows[0]));
}));

// Status-only update: ONLY the assigned teacher sets status (Pending ->
// In Progress when work starts -> Completed). Admin/coordinator see the
// status but cannot change it. Name/due date/assignee are never read here.
router.patch('/:id/status', checkRole('teacher'), asyncHandler(async (req, res) => {
  const status = (req.body || {}).status;
  if (!STATUSES.includes(status)) return fail(res, 400, `Status must be one of: ${STATUSES.join(', ')}.`);
  const { rows: existing } = await db.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.id]);
  if (!existing[0]) return fail(res, 404, 'Task not found.');
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId || existing[0].assigned_teacher_id !== teacherId) {
      return fail(res, 403, 'You can only update tasks assigned to you.');
    }
  }
  const remarks = cleanRemarks((req.body || {}).remarks);
  await db.query('UPDATE tasks SET status = $1, updated_at = NOW() WHERE task_id = $2', [status, req.params.id]);
  const { rows } = await db.query(`${SELECT_TASK} WHERE tk.task_id = $1`, [req.params.id]);
  if (status !== existing[0].status || remarks) {
    await recordHistory({
      task: rows[0],
      eventType: status !== existing[0].status ? 'status_changed' : 'remarks',
      actor: req.user, fromStatus: existing[0].status, toStatus: status, remarks,
      details: status !== existing[0].status
        ? `Status changed from ${existing[0].status} to ${status}` : 'Remarks added',
    });
  }
  if (existing[0].created_by && status !== existing[0].status) {
    await notifyUsers([existing[0].created_by], {
      type: 'task_status', icon: 'fa-list-check',
      title: `Task ${status}: ${rows[0].task_name}`,
      message: `${rows[0].teacher_name} set the status to ${status}.${remarks ? ' Remarks: ' + remarks : ''}`,
      url: { admin: '/admin/tasks.html', coordinator: '/coordinator/tasks.html' },
      entityType: 'task', entityId: req.params.id,
      dedupeKey: `task-status-${req.params.id}-${status}-${Date.now()}`,
    });
  }
  return ok(res, present(rows[0]));
}));

router.delete('/:id', MANAGERS, asyncHandler(async (req, res) => {
  const { rows: existing } = await db.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.id]);
  if (!existing[0]) return fail(res, 404, 'Task not found.');
  // Recorded before the delete; the snapshot row survives the task.
  await recordHistory({
    task: existing[0], eventType: 'deleted', actor: req.user,
    fromStatus: existing[0].status, remarks: (req.body || {}).remarks,
    details: 'Task deleted',
  });
  const { rowCount } = await db.query('DELETE FROM tasks WHERE task_id = $1', [req.params.id]);
  if (rowCount && existing[0]) {
    await notifyTeacher(existing[0].assigned_teacher_id, {
      type: 'task_deleted', icon: 'fa-list-check',
      title: `Task removed: ${existing[0].task_name}`,
      message: 'This task was deleted by the office.',
      url: '/teacher/my-tasks.html', entityType: 'task', entityId: req.params.id,
      dedupeKey: `task-deleted-${req.params.id}`,
    });
  }
  if (!rowCount) return fail(res, 404, 'Task not found.');
  return ok(res, { message: 'Task deleted successfully.' });
}));

module.exports = router;
