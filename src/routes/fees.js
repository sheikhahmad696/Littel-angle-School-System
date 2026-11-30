const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields } = require('../utils');

const router = express.Router();
router.use(verifyToken);

// --- Fee vouchers ---
router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  if (req.user.role === 'student' && req.user.ref_id) { params.push(req.user.ref_id); where.push(`student_id = $${params.length}`); }
  if (req.query.status) { params.push(req.query.status); where.push(`status = $${params.length}`); }
  if (req.query.student_id) { params.push(req.query.student_id); where.push(`student_id = $${params.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM fees ${w}`, params);
  const rows = await db.query(`SELECT * FROM fees ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
  return res.json({ success: true, data: rows.rows, pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total,
    COALESCE(SUM(amount) FILTER (WHERE status='Paid'),0)::float AS collected,
    COALESCE(SUM(total_amount) FILTER (WHERE status='Pending'),0)::float AS pending,
    COUNT(*) FILTER (WHERE status='Overdue')::int AS overdue FROM fees`);
  return ok(res, rows[0]);
}));

// --- Fee structure ---
router.get('/structure/list', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM fee_structure ORDER BY year DESC, class_name');
  return ok(res, rows);
}));
router.post('/structure', checkRole('admin'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['class_name', 'month', 'year', 'amount']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  try {
    const { rows } = await db.query(
      'INSERT INTO fee_structure (class_name, month, year, amount, due_date) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [b.class_name, b.month, b.year, b.amount, b.due_date || null]
    );
    return res.status(201).json({ success: true, message: 'Fee structure saved.', data: rows[0] });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A fee structure for this class, month and year already exists.');
    throw e;
  }
}));

module.exports = router;

router.get('/:id', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM fees WHERE fee_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Fee voucher not found.');
  if (req.user.role === 'student' && rows[0].student_id !== req.user.ref_id) return fail(res, 403, 'You can only view your own fees.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['student_id', 'month', 'year', 'amount']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  const total = Number(b.amount) + Number(b.fine_amount || 0);
  try {
    const { rows } = await db.query(
      `INSERT INTO fees (student_id, student_name, class_name, month, year, amount, fine_amount, total_amount, due_date, payment_method, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Pending') RETURNING *`,
      [b.student_id, b.student_name || null, b.class_name || null, b.month, b.year, b.amount, b.fine_amount || 0, total, b.due_date || null, b.payment_method || 'Cash']
    );
    return res.status(201).json({ success: true, message: 'Fee voucher created successfully.', data: rows[0] });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A voucher for this student, month and year already exists.');
    if (e.code === '23503') return fail(res, 400, 'That student does not exist.');
    throw e;
  }
}));

// Record a real payment: creates a payment_transactions row and marks the
// voucher Paid. This is what "record payment" means — not just a status flip.
router.post('/:id/pay', checkRole('admin'), asyncHandler(async (req, res) => {
  const { amount, payment_method, transaction_ref } = req.body || {};
  if (!amount || Number(amount) <= 0) return fail(res, 400, 'A payment amount greater than 0 is required.');
  const fee = await db.query('SELECT * FROM fees WHERE fee_id = $1', [req.params.id]);
  if (!fee.rows[0]) return fail(res, 404, 'Fee voucher not found.');
  if (fee.rows[0].status === 'Paid') return fail(res, 400, 'This voucher is already paid.');
  const { rows } = await db.query(
    `INSERT INTO payment_transactions (fee_id, student_id, amount, payment_method, transaction_ref, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.params.id, fee.rows[0].student_id, amount, payment_method || 'Cash', transaction_ref || null, req.user.id]
  );
  await db.query(`UPDATE fees SET status='Paid', payment_date=CURRENT_DATE, payment_method=$1, transaction_id=$2 WHERE fee_id=$3`,
    [payment_method || 'Cash', transaction_ref || rows[0].receipt_no, req.params.id]);
  return res.status(201).json({ success: true, message: 'Payment recorded successfully.', data: rows[0] });
}));

router.get('/:id/payments', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM payment_transactions WHERE fee_id = $1 ORDER BY paid_at DESC', [req.params.id]);
  return ok(res, rows);
}));

router.put('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const { rowCount } = await db.query(
    `UPDATE fees SET amount = COALESCE($1, amount), fine_amount = COALESCE($2, fine_amount),
     total_amount = COALESCE($1, amount) + COALESCE($2, fine_amount), due_date = COALESCE($3, due_date),
     status = COALESCE($4, status) WHERE fee_id = $5`,
    [b.amount ?? null, b.fine_amount ?? null, b.due_date ?? null, b.status ?? null, req.params.id]
  );
  if (!rowCount) return fail(res, 404, 'Fee voucher not found.');
  return ok(res, { message: 'Fee voucher updated successfully.' });
}));

router.delete('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM fees WHERE fee_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Fee voucher not found.');
  return ok(res, { message: 'Fee voucher deleted successfully.' });
}));

