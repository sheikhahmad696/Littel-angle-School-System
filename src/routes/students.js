const express = require('express');
const db = require('../db');
const { verifyToken, checkRole, scopeStudent } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields, buildUpdate } = require('../utils');

const router = express.Router();
router.use(verifyToken, scopeStudent);

const ALLOWED = ['name', 'class', 'class_id', 'roll_no', 'parent_name', 'contact', 'email', 'address', 'gender', 'dob', 'blood_group', 'admission_date', 'previous_school', 'father_occupation', 'mother_name', 'emergency_contact', 'status'];

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const { class: cls, status, search } = req.query;
  const where = [];
  const params = [];
  if (req.studentScope) { params.push(req.studentScope); where.push(`student_id = $${params.length}`); }
  if (cls) { params.push(cls); where.push(`class = $${params.length}`); }
  if (status) { params.push(status); where.push(`status = $${params.length}`); }
  if (search) {
    params.push(`%${search}%`);
    where.push(`(name ILIKE $${params.length} OR student_id ILIKE $${params.length} OR parent_name ILIKE $${params.length} OR contact ILIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM students ${w}`, params);
  const rows = await db.query(
    `SELECT * FROM students ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return res.json({ success: true, data: rows.rows, pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE status='active')::int AS active,
    COUNT(*) FILTER (WHERE status='inactive')::int AS inactive
    FROM students`);
  return ok(res, rows[0]);
}));

router.get('/recent', asyncHandler(async (req, res) => {
  const limit = Math.min(20, parseInt(req.query.limit, 10) || 5);
  const { rows } = await db.query('SELECT student_id, name, class, parent_name, contact, status FROM students ORDER BY created_at DESC LIMIT $1', [limit]);
  return ok(res, rows);
}));

router.get('/classes', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT class_name AS class FROM classes ORDER BY class_name');
  return ok(res, rows);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  if (req.studentScope && req.params.id !== req.studentScope) return fail(res, 403, 'You can only view your own record.');
  const { rows } = await db.query('SELECT * FROM students WHERE student_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['name', 'class', 'roll_no', 'parent_name', 'contact']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO students (name, class, class_id, roll_no, parent_name, contact, email, address, gender, dob, blood_group, admission_date, previous_school, father_occupation, mother_name, emergency_contact, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [b.name, b.class, b.class_id || null, b.roll_no, b.parent_name, b.contact, b.email || null, b.address || null, b.gender || 'Male', b.dob || null, b.blood_group || null, b.admission_date || null, b.previous_school || null, b.father_occupation || null, b.mother_name || null, b.emergency_contact || null, b.status || 'active']
    );
    return res.status(201).json({ success: true, message: 'Student created successfully.', data: rows[0] });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A student with that class and roll number (or student ID) already exists.');
    throw e;
  }
}));

router.put('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { sets, values } = buildUpdate(req.body || {}, ALLOWED);
  if (!sets.length) return fail(res, 400, 'No changes provided.');
  values.push(req.params.id);
  const { rowCount } = await db.query(`UPDATE students SET ${sets.join(', ')}, updated_at = NOW() WHERE student_id = $${values.length}`, values);
  if (!rowCount) return fail(res, 404, 'Student not found.');
  return ok(res, { message: 'Student updated successfully.' });
}));

router.delete('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM students WHERE student_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Student not found.');
  return ok(res, { message: 'Student deleted successfully.' });
}));

router.put('/:id/toggle-status', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE students SET status = CASE WHEN status='active' THEN 'inactive' ELSE 'active' END, updated_at = NOW()
     WHERE student_id = $1 RETURNING status`, [req.params.id]
  );
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, { message: `Student status updated to ${rows[0].status}.`, newStatus: rows[0].status });
}));

module.exports = router;
