const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, requireFields } = require('../utils');

const router = express.Router();
router.use(verifyToken);

function scope(req, type) {
  // Students see only their own attendance.
  if (req.user.role === 'student' && type === 'student') return req.user.ref_id;
  return null;
}

router.get('/students', asyncHandler(async (req, res) => {
  const params = ['student'];
  const where = [`type = $1`];
  const mine = scope(req, 'student');
  if (mine) { params.push(mine); where.push(`ref_id = $${params.length}`); }
  if (req.query.student_id) { params.push(req.query.student_id); where.push(`ref_id = $${params.length}`); }
  if (req.query.date) { params.push(req.query.date); where.push(`date = $${params.length}`); }
  if (req.query.class_name) { params.push(req.query.class_name); where.push(`class_name = $${params.length}`); }
  const { rows } = await db.query(`SELECT * FROM attendance WHERE ${where.join(' AND ')} ORDER BY date DESC, name`, params);
  return ok(res, rows);
}));

router.get('/teachers', asyncHandler(async (req, res) => {
  const params = ['teacher'];
  const where = [`type = $1`];
  if (req.query.teacher_id) { params.push(req.query.teacher_id); where.push(`ref_id = $${params.length}`); }
  if (req.query.date) { params.push(req.query.date); where.push(`date = $${params.length}`); }
  const { rows } = await db.query(`SELECT * FROM attendance WHERE ${where.join(' AND ')} ORDER BY date DESC, name`, params);
  return ok(res, rows);
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE status='present')::int AS present,
    COUNT(*) FILTER (WHERE status='absent')::int AS absent,
    COUNT(*) FILTER (WHERE status='late')::int AS late,
    COUNT(*) FILTER (WHERE status='leave')::int AS leave FROM attendance`);
  return ok(res, rows[0]);
}));

// Mark one student's attendance. One row per student per day (unique key).
router.post('/students', checkRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['ref_id', 'date', 'status']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  if (!['present', 'absent', 'late', 'leave'].includes(b.status)) return fail(res, 400, 'Status must be present, absent, late or leave.');
  try {
    const { rows } = await db.query(
      `INSERT INTO attendance (type, ref_id, name, class_name, date, status, remarks)
       VALUES ('student',$1,$2,$3,$4,$5,$6)
       ON CONFLICT (type, ref_id, date) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
       RETURNING *`,
      [b.ref_id, b.name || null, b.class_name || null, b.date, b.status, b.remarks || null]
    );
    return res.status(201).json({ success: true, message: 'Student attendance marked successfully.', data: rows[0] });
  } catch (e) {
    if (e.code === '23503') return fail(res, 400, 'That student does not exist.');
    throw e;
  }
}));

// Mark a whole class roster for a date in one call.
router.post('/students/bulk', checkRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { date, records } = req.body || {};
  if (!date || !Array.isArray(records) || !records.length) return fail(res, 400, 'Provide a date and a records array.');
  const saved = [];
  for (const r of records) {
    if (!r.ref_id || !r.status) continue;
    const { rows } = await db.query(
      `INSERT INTO attendance (type, ref_id, name, class_name, date, status, remarks)
       VALUES ('student',$1,$2,$3,$4,$5,$6)
       ON CONFLICT (type, ref_id, date) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
       RETURNING *`,
      [r.ref_id, r.name || null, r.class_name || null, date, r.status, r.remarks || null]
    );
    saved.push(rows[0]);
  }
  return res.status(201).json({ success: true, message: `${saved.length} attendance records saved.`, data: saved });
}));

router.post('/teachers', checkRole('admin'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['ref_id', 'date', 'status']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  const { rows } = await db.query(
    `INSERT INTO attendance (type, ref_id, name, class_name, date, status, remarks)
     VALUES ('teacher',$1,$2,$3,$4,$5,$6)
     ON CONFLICT (type, ref_id, date) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
     RETURNING *`,
    [b.ref_id, b.name || null, null, b.date, b.status, b.remarks || null]
  );
  return res.status(201).json({ success: true, message: 'Teacher attendance marked successfully.', data: rows[0] });
}));

router.put('/students/:id', checkRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`UPDATE attendance SET status = COALESCE($1, status), remarks = COALESCE($2, remarks) WHERE attendance_id = $3 AND type='student'`,
    [req.body.status ?? null, req.body.remarks ?? null, req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance updated successfully.' });
}));

router.delete('/students/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`DELETE FROM attendance WHERE attendance_id = $1 AND type='student'`, [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance deleted successfully.' });
}));

router.put('/teachers/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`UPDATE attendance SET status = COALESCE($1, status), remarks = COALESCE($2, remarks) WHERE attendance_id = $3 AND type='teacher'`, [req.body.status ?? null, req.body.remarks ?? null, req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance updated successfully.' });
}));

router.delete('/teachers/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`DELETE FROM attendance WHERE attendance_id = $1 AND type='teacher'`, [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance deleted successfully.' });
}));

module.exports = router;
