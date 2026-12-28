// Attendance Task (Sofia, 2026-12-24): coordinator (or admin) assigns
// ONE teacher per day to mark attendance. UNIQUE(assignment_date) +
// upsert enforces "only 1 teacher daily" — assigning again for the same
// date replaces that day's teacher, never duplicates.
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler } = require('../utils');
const { todayKarachi, normalizeDate, resolveTeacherId, assignmentForDate } = require('../attendanceAssignment');
const { notifyTeacher, notifyRoles } = require('../notifications');

const router = express.Router();
router.use(verifyToken);

const MANAGERS = checkRole('admin', 'coordinator');

const SELECT_ASSIGNMENT = `
  SELECT a.assignment_id, a.assignment_date, a.teacher_id, a.assigned_by,
         a.assigned_by_role, a.assigned_by_name, a.created_at, a.updated_at,
         t.name AS teacher_name, t.email AS teacher_email,
         t.specialization AS teacher_specialization, t.photo AS teacher_photo,
         t.status AS teacher_status
    FROM attendance_assignments a
    JOIN teachers t ON t.teacher_id = a.teacher_id`;

function present(row) {
  return row ? { ...row, assignment_date: normalizeDate(row.assignment_date) } : row;
}

// Am I the teacher assigned to mark attendance today? (Asia/Karachi)
// Admin/coordinator are unrestricted, so they always get assigned=true.
router.get('/me/today', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const date = todayKarachi();
  const assignment = await assignmentForDate(date);
  if (req.user.role !== 'teacher') {
    return ok(res, { assigned: true, unrestricted: true, date, teacher: assignment });
  }
  const teacherId = await resolveTeacherId(req.user);
  return ok(res, {
    assigned: !!(teacherId && assignment && assignment.teacher_id === teacherId),
    unrestricted: false,
    date,
    teacher_id: teacherId,
    teacher: assignment,
  });
}));

// History / single date. ?date=YYYY-MM-DD returns that day's assignment
// (or null); otherwise recent assignments, newest first.
router.get('/', MANAGERS, asyncHandler(async (req, res) => {
  const date = normalizeDate(req.query.date);
  if (date) return ok(res, await assignmentForDate(date));
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const params = [];
  const where = [];
  const from = normalizeDate(req.query.from);
  const to = normalizeDate(req.query.to);
  if (from) { params.push(from); where.push(`a.assignment_date >= $${params.length}`); }
  if (to) { params.push(to); where.push(`a.assignment_date <= $${params.length}`); }
  params.push(limit);
  const { rows } = await db.query(
    `${SELECT_ASSIGNMENT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY a.assignment_date DESC LIMIT $${params.length}`,
    params
  );
  return ok(res, rows.map(present));
}));

router.get('/:date', MANAGERS, asyncHandler(async (req, res) => {
  const date = normalizeDate(req.params.date);
  if (!date) return fail(res, 400, 'A valid date is required.');
  return ok(res, await assignmentForDate(date));
}));

// Assign (or replace) the one teacher for a date. Default: today PKT.
async function assign(req, res) {
  const b = req.body || {};
  const date = normalizeDate(b.assignment_date || b.date) || todayKarachi();
  const teacherId = parseInt(b.teacher_id ?? b.assigned_teacher_id, 10);
  if (!teacherId || Number.isNaN(teacherId)) return fail(res, 400, 'Select a teacher to assign.');
  const { rows: teacher } = await db.query('SELECT teacher_id, name FROM teachers WHERE teacher_id = $1', [teacherId]);
  if (!teacher[0]) return fail(res, 400, 'That teacher does not exist.');
  const previous = await assignmentForDate(date);
  await db.query(
    `INSERT INTO attendance_assignments (assignment_date, teacher_id, assigned_by, assigned_by_role, assigned_by_name)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (assignment_date) DO UPDATE SET
       teacher_id = EXCLUDED.teacher_id,
       assigned_by = EXCLUDED.assigned_by,
       assigned_by_role = EXCLUDED.assigned_by_role,
       assigned_by_name = EXCLUDED.assigned_by_name,
       updated_at = NOW()`,
    [date, teacherId, req.user.id, req.user.role, req.user.name || null]
  );
  const assignment = await assignmentForDate(date);
  if (!previous || previous.teacher_id !== teacherId) {
    await notifyTeacher(teacherId, {
      type: 'attendance_assigned', icon: 'fa-user-check',
      title: 'You are assigned to mark attendance',
      message: `You will mark student attendance on ${date}.`,
      url: '/teacher/attendance.html', entityType: 'attendance_assignment', entityId: date,
      dedupeKey: `attendance-assigned-${date}-${teacherId}-${Date.now()}`,
    });
    if (previous) {
      await notifyTeacher(previous.teacher_id, {
        type: 'attendance_unassigned', icon: 'fa-user-check',
        title: 'Attendance assignment changed',
        message: `You are no longer assigned to mark attendance on ${date}.`,
        url: '/teacher/teacher-dashboard.html', entityType: 'attendance_assignment', entityId: date,
        dedupeKey: `attendance-unassigned-${date}-${previous.teacher_id}-${Date.now()}`,
      });
    }
    await notifyRoles(['admin', 'coordinator'], {
      type: 'attendance_assigned', icon: 'fa-user-check',
      title: `Attendance task: ${teacher[0].name}`,
      message: `${teacher[0].name} is assigned to mark attendance on ${date}.`,
      url: { admin: '/admin/attendance-task.html', coordinator: '/coordinator/attendance-task.html' },
      entityType: 'attendance_assignment', entityId: date,
      dedupeKey: `attendance-assigned-mgr-${date}-${teacherId}-${Date.now()}`,
      excludeUserId: req.user.id,
    });
  }
  return res.status(201).json({
    success: true,
    message: `${teacher[0].name} is assigned to mark attendance on ${date}.`,
    data: assignment,
  });
}
router.post('/', MANAGERS, asyncHandler(assign));
router.put('/', MANAGERS, asyncHandler(assign));

// Remove a day's assignment: DELETE /:date, or DELETE /?date= / body date.
async function remove(req, res) {
  const date = normalizeDate(req.params.date || req.query.date || (req.body || {}).date || (req.body || {}).assignment_date);
  if (!date) return fail(res, 400, 'A valid date is required.');
  const previous = await assignmentForDate(date);
  const { rowCount } = await db.query('DELETE FROM attendance_assignments WHERE assignment_date = $1', [date]);
  if (!rowCount) return fail(res, 404, 'No attendance assignment found for that date.');
  if (previous) {
    await notifyTeacher(previous.teacher_id, {
      type: 'attendance_unassigned', icon: 'fa-user-check',
      title: 'Attendance assignment removed',
      message: `You are no longer assigned to mark attendance on ${date}.`,
      url: '/teacher/teacher-dashboard.html', entityType: 'attendance_assignment', entityId: date,
      dedupeKey: `attendance-removed-${date}-${previous.teacher_id}-${Date.now()}`,
    });
    await notifyRoles(['admin', 'coordinator'], {
      type: 'attendance_unassigned', icon: 'fa-user-check',
      title: 'Attendance assignment removed',
      message: `No teacher is assigned to mark attendance on ${date}.`,
      url: { admin: '/admin/attendance-task.html', coordinator: '/coordinator/attendance-task.html' },
      entityType: 'attendance_assignment', entityId: date,
      dedupeKey: `attendance-removed-mgr-${date}-${Date.now()}`,
      excludeUserId: req.user.id,
    });
  }
  return ok(res, { message: `Attendance assignment removed for ${date}.`, date });
}
router.delete('/:date', MANAGERS, asyncHandler(remove));
router.delete('/', MANAGERS, asyncHandler(remove));

module.exports = router;
