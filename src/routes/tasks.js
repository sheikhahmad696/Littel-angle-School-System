// Tasks (Sofia, 2026-12-24): coordinator (or admin) creates tasks and
// assigns them TO TEACHERS; the teacher owns the status (Pending on
// create, then In Progress / Completed from My Tasks) and managers only
// see it. Students have no access.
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
  if (teacherId !== undefined && parseInt(teacherId, 10) !== existing[0].assigned_teacher_id) {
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
  await db.query('UPDATE tasks SET status = $1, updated_at = NOW() WHERE task_id = $2', [status, req.params.id]);
  const { rows } = await db.query(`${SELECT_TASK} WHERE tk.task_id = $1`, [req.params.id]);
  if (existing[0].created_by && status !== existing[0].status) {
    await notifyUsers([existing[0].created_by], {
      type: 'task_status', icon: 'fa-list-check',
      title: `Task ${status}: ${rows[0].task_name}`,
      message: `${rows[0].teacher_name} set the status to ${status}.`,
      url: { admin: '/admin/tasks.html', coordinator: '/coordinator/tasks.html' },
      entityType: 'task', entityId: req.params.id,
      dedupeKey: `task-status-${req.params.id}-${status}-${Date.now()}`,
    });
  }
  return ok(res, present(rows[0]));
}));

router.delete('/:id', MANAGERS, asyncHandler(async (req, res) => {
  const { rows: existing } = await db.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.id]);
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
