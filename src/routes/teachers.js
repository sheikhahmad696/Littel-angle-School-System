const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields, buildUpdate } = require('../utils');

const router = express.Router();
router.use(verifyToken);
const ALLOWED = ['name', 'email', 'phone', 'qualification', 'specialization', 'joining_date', 'salary', 'status', 'department', 'address', 'gender'];

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  if (req.query.status) { params.push(req.query.status); where.push(`status = $${params.length}`); }
  if (req.query.search) { params.push(`%${req.query.search}%`); where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM teachers ${w}`, params);
  const rows = await db.query(`SELECT * FROM teachers ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
  return res.json({ success: true, data: rows.rows, pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='active')::int AS active FROM teachers`);
  return ok(res, rows[0]);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM teachers WHERE teacher_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Teacher not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['name', 'email', 'phone']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO teachers (name, email, phone, qualification, specialization, joining_date, salary, status, department, address, gender)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [b.name, b.email, b.phone, b.qualification || null, b.specialization || null, b.joining_date || null, b.salary || 50000, b.status || 'active', b.department || 'General', b.address || null, b.gender || 'Male']
    );
    return res.status(201).json({ success: true, message: 'Teacher added successfully.', data: rows[0] });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A teacher with that email already exists.');
    throw e;
  }
}));

router.put('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { sets, values } = buildUpdate(req.body || {}, ALLOWED);
  if (!sets.length) return fail(res, 400, 'No changes provided.');
  values.push(req.params.id);
  const { rowCount } = await db.query(`UPDATE teachers SET ${sets.join(', ')}, updated_at = NOW() WHERE teacher_id = $${values.length}`, values);
  if (!rowCount) return fail(res, 404, 'Teacher not found.');
  return ok(res, { message: 'Teacher updated successfully.' });
}));

router.delete('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM teachers WHERE teacher_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Teacher not found.');
  return ok(res, { message: 'Teacher deleted successfully.' });
}));

module.exports = router;
