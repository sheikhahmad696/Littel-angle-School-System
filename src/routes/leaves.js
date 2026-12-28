// Teacher Leave Management (Sofia, 2026-12-27) — strict two-step flow:
//   teacher submits -> Pending Coordinator
//   coordinator approves (forwards) -> Pending Admin
//   admin approves -> Approved (final)
//   coordinator OR admin rejects (note required) -> Rejected, reason shown
//   to the teacher. A coordinator rejection never reaches the admin, and
//   the admin cannot act before the coordinator has approved. Only
//   exception: if no coordinator account exists at all, the request goes
//   straight to Pending Admin so it is never stuck with nobody to act.
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams } = require('../utils');
const { normalizeDate, resolveTeacherId } = require('../attendanceAssignment');
const { notifyRoles, notifyTeacher, notifyUsers, userIdsForRoles } = require('../notifications');

const router = express.Router();
router.use(verifyToken);

const LEAVE_TYPES = ['Sick Leave', 'Casual Leave', 'Annual Leave', 'Emergency Leave', 'Personal Leave', 'Other'];
const DURATIONS = ['Full Day', 'Half Day'];
const STATUSES = ['Pending Coordinator', 'Pending Admin', 'Approved', 'Rejected', 'Cancelled'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const SELECT_LEAVE = `
  SELECT l.*, t.name AS teacher_name, t.email AS teacher_email,
         t.specialization AS teacher_specialization, t.photo AS teacher_photo
    FROM leave_requests l
    JOIN teachers t ON t.teacher_id = l.teacher_id`;

function present(row) {
  if (!row) return row;
  return {
    ...row,
    from_date: normalizeDate(row.from_date),
    to_date: normalizeDate(row.to_date),
    days: (() => {
      const f = normalizeDate(row.from_date); const t = normalizeDate(row.to_date);
      if (!f || !t) return null;
      return Math.round((Date.parse(t) - Date.parse(f)) / 86400000) + 1;
    })(),
  };
}

async function getLeave(id) {
  const { rows } = await db.query(`${SELECT_LEAVE} WHERE l.leave_id = $1`, [id]);
  return rows[0] || null;
}

function leaveSummary(row) {
  const f = normalizeDate(row.from_date); const t = normalizeDate(row.to_date);
  const range = f === t ? f : `${f} to ${t}`;
  return `${row.leave_type} (${row.duration_type}) — ${range}`;
}

// Teacher submits a leave request.
router.post('/', checkRole('teacher'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const teacherId = await resolveTeacherId(req.user);
  if (!teacherId) return fail(res, 403, 'Your login is not linked to a teacher record. Please contact the school office.');
  const leaveType = String(b.leave_type || 'Casual Leave').trim();
  if (!LEAVE_TYPES.includes(leaveType)) return fail(res, 400, `Leave type must be one of: ${LEAVE_TYPES.join(', ')}.`);
  const duration = String(b.duration_type || 'Full Day').trim();
  if (!DURATIONS.includes(duration)) return fail(res, 400, `Duration must be one of: ${DURATIONS.join(', ')}.`);
  const from = normalizeDate(b.from_date);
  const to = normalizeDate(b.to_date || b.from_date);
  if (!from || !to) return fail(res, 400, 'Valid From and To dates are required.');
  if (to < from) return fail(res, 400, 'To date cannot be before From date.');
  if (duration === 'Half Day' && to !== from) return fail(res, 400, 'Half Day leave is for a single date — keep From and To the same.');
  const reason = String(b.reason || '').trim();
  if (!reason) return fail(res, 400, 'Please write the reason for your leave.');
  const startTime = b.start_time ? String(b.start_time).trim() : null;
  const endTime = b.end_time ? String(b.end_time).trim() : null;
  for (const [label, v] of [['Start time', startTime], ['End time', endTime]]) {
    if (v && !TIME_RE.test(v)) return fail(res, 400, `${label} must be in HH:MM format.`);
  }
  if (startTime && endTime && endTime <= startTime) return fail(res, 400, 'End time must be after start time.');
  // No overlapping live request for the same teacher.
  const { rows: clash } = await db.query(
    `SELECT leave_id, from_date, to_date, status FROM leave_requests
      WHERE teacher_id = $1
        AND status IN ('Pending Coordinator','Pending Admin','Approved')
        AND from_date <= $3 AND to_date >= $2
      ORDER BY from_date LIMIT 1`,
    [teacherId, from, to]);
  if (clash[0]) {
    return fail(res, 409,
      `You already have a ${clash[0].status} leave request overlapping these dates (${normalizeDate(clash[0].from_date)} to ${normalizeDate(clash[0].to_date)}).`);
  }
  const coordinatorIds = await userIdsForRoles(['coordinator']);
  const status = coordinatorIds.length ? 'Pending Coordinator' : 'Pending Admin';
  const { rows } = await db.query(
    `INSERT INTO leave_requests
       (teacher_id, leave_type, duration_type, from_date, to_date, start_time, end_time, reason, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING leave_id`,
    [teacherId, leaveType, duration, from, to, startTime, endTime, reason, status]);
  const created = await getLeave(rows[0].leave_id);
  const payload = {
    type: 'leave_submitted', icon: 'fa-calendar-alt',
    title: `New leave request from ${created.teacher_name}`,
    message: `${leaveSummary(created)}. Reason: ${reason}`,
    entityType: 'leave', entityId: created.leave_id,
    dedupeKey: `leave-submitted-${created.leave_id}`,
  };
  if (coordinatorIds.length) {
    await notifyUsers(coordinatorIds, { ...payload, url: '/coordinator/leave-requests.html' });
  } else {
    await notifyRoles(['admin'], { ...payload, url: '/admin/leave-requests.html' });
  }
  return res.status(201).json({
    success: true,
    message: status === 'Pending Coordinator'
      ? 'Leave request submitted. It has gone to the coordinator for approval.'
      : 'Leave request submitted. It has gone to the admin for approval.',
    data: present(created),
  });
}));

// List: teacher = own only; coordinator/admin = all (status/search filters).
router.get('/', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId) return res.json({ success: true, data: [], pagination: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: limit } });
    params.push(teacherId); where.push(`l.teacher_id = $${params.length}`);
  }
  if (req.query.status) {
    if (!STATUSES.includes(req.query.status)) return fail(res, 400, `Status must be one of: ${STATUSES.join(', ')}.`);
    params.push(req.query.status); where.push(`l.status = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(t.name ILIKE $${params.length} OR l.leave_type ILIKE $${params.length} OR l.reason ILIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(
    `SELECT COUNT(*)::int AS total FROM leave_requests l JOIN teachers t ON t.teacher_id = l.teacher_id ${w}`, params);
  const { rows } = await db.query(
    `${SELECT_LEAVE} ${w}
      ORDER BY CASE WHEN l.status IN ('Pending Coordinator','Pending Admin') THEN 0 ELSE 1 END,
               l.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  return res.json({
    success: true,
    data: rows.map(present),
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

// Stat cards, scoped like the list. "awaiting_me" = requests this role
// must act on next (coordinator: Pending Coordinator, admin: Pending Admin).
router.get('/stats', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const params = [];
  let scope = '';
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId) return ok(res, { total: 0, pending_coordinator: 0, pending_admin: 0, approved: 0, rejected: 0, cancelled: 0, awaiting_me: 0 });
    params.push(teacherId);
    scope = `WHERE teacher_id = $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
       COALESCE(SUM(CASE WHEN status = 'Pending Coordinator' THEN 1 ELSE 0 END), 0)::int AS pending_coordinator,
       COALESCE(SUM(CASE WHEN status = 'Pending Admin' THEN 1 ELSE 0 END), 0)::int AS pending_admin,
       COALESCE(SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END), 0)::int AS approved,
       COALESCE(SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END), 0)::int AS rejected,
       COALESCE(SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END), 0)::int AS cancelled
     FROM leave_requests ${scope}`,
    params);
  const d = rows[0];
  d.awaiting_me = req.user.role === 'coordinator' ? d.pending_coordinator
    : req.user.role === 'admin' ? d.pending_admin : 0;
  return ok(res, d);
}));

router.get('/:id', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const row = await getLeave(req.params.id);
  if (!row) return fail(res, 404, 'Leave request not found.');
  if (req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (!teacherId || row.teacher_id !== teacherId) return fail(res, 403, 'You can only view your own leave requests.');
  }
  return ok(res, present(row));
}));

function cleanDecision(req, res) {
  const b = req.body || {};
  const action = String(b.action || '').trim().toLowerCase();
  if (!['approve', 'reject'].includes(action)) {
    fail(res, 400, 'Action must be approve or reject.');
    return null;
  }
  const note = String(b.note || '').trim() || null;
  if (action === 'reject' && !note) {
    fail(res, 400, 'Please write the reason for rejecting this leave request.');
    return null;
  }
  return { action, note };
}

// Step 1: coordinator approves (forwards to admin) or rejects with reason.
router.post('/:id/coordinator-decision', checkRole('coordinator'), asyncHandler(async (req, res) => {
  const d = cleanDecision(req, res);
  if (!d) return undefined;
  const row = await getLeave(req.params.id);
  if (!row) return fail(res, 404, 'Leave request not found.');
  if (row.status !== 'Pending Coordinator') {
    return fail(res, 409, `This request is ${row.status} — the coordinator step is already done.`);
  }
  const status = d.action === 'approve' ? 'Pending Admin' : 'Rejected';
  await db.query(
    `UPDATE leave_requests SET status = $1, coordinator_id = $2, coordinator_name = $3,
       coordinator_decision = $4, coordinator_note = $5, coordinator_at = NOW(),
       rejected_by_role = $6, updated_at = NOW()
     WHERE leave_id = $7`,
    [status, req.user.id, req.user.name || null,
     d.action === 'approve' ? 'Approved' : 'Rejected', d.note,
     d.action === 'reject' ? 'coordinator' : null, req.params.id]);
  const updated = await getLeave(req.params.id);
  if (d.action === 'approve') {
    await notifyRoles(['admin'], {
      type: 'leave_forwarded', icon: 'fa-calendar-check',
      title: `Leave request awaiting your approval — ${updated.teacher_name}`,
      message: `Coordinator approved: ${leaveSummary(updated)}.${d.note ? ' Note: ' + d.note : ''}`,
      url: '/admin/leave-requests.html', entityType: 'leave', entityId: updated.leave_id,
      dedupeKey: `leave-forwarded-${updated.leave_id}`,
    });
    await notifyTeacher(updated.teacher_id, {
      type: 'leave_coordinator_approved', icon: 'fa-calendar-check',
      title: 'Coordinator approved your leave request',
      message: `${leaveSummary(updated)} — now waiting for final admin approval.${d.note ? ' Note: ' + d.note : ''}`,
      url: '/teacher/leave.html', entityType: 'leave', entityId: updated.leave_id,
      dedupeKey: `leave-coord-approved-${updated.leave_id}`,
    });
  } else {
    await notifyTeacher(updated.teacher_id, {
      type: 'leave_rejected', icon: 'fa-calendar-xmark',
      title: 'Your leave request was rejected by the coordinator',
      message: `${leaveSummary(updated)}. Reason: ${d.note}`,
      url: '/teacher/leave.html', entityType: 'leave', entityId: updated.leave_id,
      dedupeKey: `leave-rejected-coord-${updated.leave_id}`,
    });
  }
  return ok(res, present(updated));
}));

// Step 2: admin final approval or rejection — only after coordinator approval.
router.post('/:id/admin-decision', checkRole('admin'), asyncHandler(async (req, res) => {
  const d = cleanDecision(req, res);
  if (!d) return undefined;
  const row = await getLeave(req.params.id);
  if (!row) return fail(res, 404, 'Leave request not found.');
  if (row.status === 'Pending Coordinator') {
    return fail(res, 409, 'This request is still with the coordinator. The admin can decide only after coordinator approval.');
  }
  if (row.status !== 'Pending Admin') {
    return fail(res, 409, `This request is already ${row.status}.`);
  }
  const status = d.action === 'approve' ? 'Approved' : 'Rejected';
  await db.query(
    `UPDATE leave_requests SET status = $1, admin_id = $2, admin_name = $3,
       admin_decision = $4, admin_note = $5, admin_at = NOW(),
       rejected_by_role = $6, updated_at = NOW()
     WHERE leave_id = $7`,
    [status, req.user.id, req.user.name || null,
     d.action === 'approve' ? 'Approved' : 'Rejected', d.note,
     d.action === 'reject' ? 'admin' : null, req.params.id]);
  const updated = await getLeave(req.params.id);
  await notifyTeacher(updated.teacher_id, {
    type: d.action === 'approve' ? 'leave_approved' : 'leave_rejected',
    icon: d.action === 'approve' ? 'fa-calendar-check' : 'fa-calendar-xmark',
    title: d.action === 'approve' ? 'Your leave is approved' : 'Your leave request was rejected by the admin',
    message: `${leaveSummary(updated)}.${d.note ? ' Note: ' + d.note : ''}`,
    url: '/teacher/leave.html', entityType: 'leave', entityId: updated.leave_id,
    dedupeKey: `leave-final-${updated.leave_id}-${status}`,
  });
  await notifyRoles(['coordinator'], {
    type: 'leave_final', icon: 'fa-calendar-alt',
    title: `Leave ${status.toLowerCase()} by admin — ${updated.teacher_name}`,
    message: `${leaveSummary(updated)}.${d.note ? ' Note: ' + d.note : ''}`,
    url: '/coordinator/leave-requests.html', entityType: 'leave', entityId: updated.leave_id,
    dedupeKey: `leave-final-coord-${updated.leave_id}-${status}`,
  });
  return ok(res, present(updated));
}));

// Teacher cancels their own request while it is still pending.
router.patch('/:id/cancel', checkRole('teacher'), asyncHandler(async (req, res) => {
  const row = await getLeave(req.params.id);
  if (!row) return fail(res, 404, 'Leave request not found.');
  const teacherId = await resolveTeacherId(req.user);
  if (!teacherId || row.teacher_id !== teacherId) return fail(res, 403, 'You can only cancel your own leave requests.');
  if (!['Pending Coordinator', 'Pending Admin'].includes(row.status)) {
    return fail(res, 409, `This request is already ${row.status} and cannot be cancelled.`);
  }
  await db.query(
    "UPDATE leave_requests SET status = 'Cancelled', updated_at = NOW() WHERE leave_id = $1",
    [req.params.id]);
  const updated = await getLeave(req.params.id);
  await notifyRoles(['coordinator', 'admin'], {
    type: 'leave_cancelled', icon: 'fa-calendar-alt',
    title: `Leave request cancelled — ${updated.teacher_name}`,
    message: leaveSummary(updated),
    url: { coordinator: '/coordinator/leave-requests.html', admin: '/admin/leave-requests.html' },
    entityType: 'leave', entityId: updated.leave_id,
    dedupeKey: `leave-cancelled-${updated.leave_id}`,
  });
  return ok(res, present(updated));
}));

module.exports = router;
