const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields } = require('../utils');

// ---------------------------------------------------------------------------
// Fee challans — self-creating tables/columns (same pattern as events.js):
// the live Neon database gets them without anyone running SQL by hand.
// Fire-and-forget — a failure must never crash the server (the tables are
// also in db/schema.sql for fresh setups / tests).
// ---------------------------------------------------------------------------
db.query(`CREATE TABLE IF NOT EXISTS student_fee_setup (
  student_id VARCHAR(20) PRIMARY KEY REFERENCES students(student_id) ON DELETE CASCADE,
  tuition_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  computer_lab_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  science_lab_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  transport_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  transport_route VARCHAR(50),
  exam_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
)`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS challan_no VARCHAR(30) UNIQUE`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS tuition_fee NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS computer_lab_fee NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS science_lab_fee NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS transport_fee NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS transport_route VARCHAR(50)`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS exam_fee NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS arrears NUMERIC(10,2) DEFAULT 0`).catch(() => {});
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS late_fee NUMERIC(10,2) DEFAULT 300`).catch(() => {});

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LATE_FEE = 300;
function monthNum(name) { const i = MONTHS.indexOf(name); return i === -1 ? null : i + 1; }
function monthShort(name) { return name ? name.slice(0, 3) : ''; }
function num(v) { const n = Number(v || 0); return Number.isFinite(n) ? n : 0; }
function todayISO() { const d = new Date(); return d.toISOString().slice(0, 10); }
// A voucher past its due date shows as Overdue (display only — the stored
// status stays 'Pending' until it is paid or an admin changes it).
function withDisplayStatus(row) {
  if (!row) return row;
  if (row.status === 'Pending' && row.due_date) {
    const due = new Date(row.due_date).toISOString().slice(0, 10);
    if (due < todayISO()) row.status = 'Overdue';
  }
  return row;
}

// --- Challan number: FV-YY-MM-NNNN, e.g. FV-26-12-0001 --------------------
// NNNN is the sequence within that month (existing vouchers that month + 1).
async function nextChallanNo(month, year) {
  const { rows } = await db.query(
    'SELECT COUNT(*)::int AS n FROM fees WHERE month = $1 AND year = $2', [month, year]);
  const yy = String(year).slice(-2);
  const mm = String(monthNum(month)).padStart(2, '0');
  return `FV-${yy}-${mm}-${String((rows[0] && rows[0].n ? rows[0].n : 0) + 1).padStart(4, '0')}`;
}

// --- Shared generation logic ---------------------------------------------
// Returns { row } on success, or { row: null, reason } when skipped.
async function generateChallan(student, month, year) {
  const setupRes = await db.query('SELECT * FROM student_fee_setup WHERE student_id = $1', [student.student_id]);
  const setup = setupRes.rows[0];
  if (!setup) return { row: null, reason: 'no fee setup' };
  const heads = num(setup.tuition_fee) + num(setup.computer_lab_fee) + num(setup.science_lab_fee)
    + num(setup.transport_fee) + num(setup.exam_fee);
  if (heads <= 0) return { row: null, reason: 'fee setup is zero' };
  const existing = await db.query(
    'SELECT fee_id FROM fees WHERE student_id = $1 AND month = $2 AND year = $3',
    [student.student_id, month, year]);
  if (existing.rows[0]) return { row: null, reason: 'challan already exists for this month' };
  // Arrears = total of this student's still-unpaid vouchers from earlier months.
  const targetNum = monthNum(month);
  const unpaid = await db.query(
    `SELECT month, year, total_amount FROM fees WHERE student_id = $1 AND status IN ('Pending','Overdue')`,
    [student.student_id]);
  let arrears = 0;
  unpaid.rows.forEach((f) => {
    const m = monthNum(f.month);
    if (m && (f.year < year || (f.year === year && m < targetNum))) arrears += num(f.total_amount);
  });
  const total = heads + arrears;
  const dueDate = `${year}-${String(targetNum).padStart(2, '0')}-10`;
  // Insert, retrying the challan number once if another voucher took it first.
  for (let attempt = 0; attempt < 3; attempt++) {
    const challanNo = await nextChallanNo(month, year);
    try {
      const { rows } = await db.query(
        `INSERT INTO fees (challan_no, student_id, student_name, class_name, month, year,
           amount, fine_amount, total_amount, due_date, status,
           tuition_fee, computer_lab_fee, science_lab_fee, transport_fee, transport_route,
           exam_fee, arrears, late_fee)
         VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,'Pending',$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [challanNo, student.student_id, student.name || null, student.class || null, month, year,
         heads, total, dueDate,
         num(setup.tuition_fee), num(setup.computer_lab_fee), num(setup.science_lab_fee),
         num(setup.transport_fee), setup.transport_route || null, num(setup.exam_fee),
         arrears, LATE_FEE]);
      return { row: rows[0] };
    } catch (e) {
      if (e.code === '23505' && attempt < 2) continue; // challan_no taken — retry
      if (e.code === '23505') return { row: null, reason: 'challan already exists for this month' };
      throw e;
    }
  }
  return { row: null, reason: 'could not generate challan' };
}

// --- Cron auth ------------------------------------------------------------
// Vercel Cron sends Authorization: Bearer <CRON_SECRET> automatically when
// the CRON_SECRET env var is set on the project. Accept that without a JWT;
// otherwise fall through to the normal admin JWT check. If CRON_SECRET is
// not set, cron calls are rejected and the admin button is the fallback.
function cronOrAdmin(req, res, next) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.authorization || '';
  if (secret && header === `Bearer ${secret}`) {
    req.user = { role: 'admin', cron: true };
    return next();
  }
  return verifyToken(req, res, () => checkRole('admin')(req, res, next));
}

const router = express.Router();

// Monthly auto-generation — MUST sit before router.use(verifyToken) so the
// Vercel cron secret is accepted. Admin JWT also works (manual button).
router.post('/generate-monthly', cronOrAdmin, asyncHandler(async (req, res) => {
  const now = new Date();
  const month = MONTHS[now.getMonth()];
  const year = now.getFullYear();
  const { rows: students } = await db.query(
    `SELECT student_id, name, class FROM students WHERE status = 'active' ORDER BY student_id`);
  let generated = 0;
  const skipped = [];
  const created = [];
  for (const s of students) {
    const { row, reason } = await generateChallan(s, month, year);
    if (row) { generated++; created.push(row); }
    else skipped.push({ student_id: s.student_id, reason });
  }
  return res.json({ success: true, message: `Generated ${generated} challan(s) for ${month} ${year}.`, data: { month, year, generated, skipped, created } });
}));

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
  return res.json({ success: true, data: rows.rows.map(withDisplayStatus), pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total,
    COALESCE(SUM(amount) FILTER (WHERE status='Paid'),0)::float AS collected,
    COALESCE(SUM(total_amount) FILTER (WHERE status='Pending'),0)::float AS pending,
    COUNT(*) FILTER (WHERE status='Overdue')::int AS overdue FROM fees`);
  return ok(res, rows[0]);
}));

// --- Per-student monthly fee setup ---
router.post('/setup', checkRole('admin'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const missing = requireFields(b, ['student_id']);
  if (missing) return fail(res, 400, missing);
  const fields = {
    tuition_fee: num(b.tuition_fee), computer_lab_fee: num(b.computer_lab_fee),
    science_lab_fee: num(b.science_lab_fee), transport_fee: num(b.transport_fee),
    transport_route: b.transport_route || null, exam_fee: num(b.exam_fee),
  };
  if (Object.values(fields).some((v) => typeof v === 'number' && v < 0)) {
    return fail(res, 400, 'Fee amounts cannot be negative.');
  }
  const exists = await db.query('SELECT student_id FROM student_fee_setup WHERE student_id = $1', [b.student_id]);
  try {
    let row;
    if (exists.rows[0]) {
      const r = await db.query(
        `UPDATE student_fee_setup SET tuition_fee=$2, computer_lab_fee=$3, science_lab_fee=$4,
         transport_fee=$5, transport_route=$6, exam_fee=$7, updated_at=NOW()
         WHERE student_id=$1 RETURNING *`,
        [b.student_id, fields.tuition_fee, fields.computer_lab_fee, fields.science_lab_fee,
         fields.transport_fee, fields.transport_route, fields.exam_fee]);
      row = r.rows[0];
    } else {
      const r = await db.query(
        `INSERT INTO student_fee_setup (student_id, tuition_fee, computer_lab_fee, science_lab_fee,
         transport_fee, transport_route, exam_fee)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [b.student_id, fields.tuition_fee, fields.computer_lab_fee, fields.science_lab_fee,
         fields.transport_fee, fields.transport_route, fields.exam_fee]);
      row = r.rows[0];
    }
    return res.status(201).json({ success: true, message: 'Monthly fee saved.', data: row });
  } catch (e) {
    if (e.code === '23503') return fail(res, 400, 'That student does not exist.');
    throw e;
  }
}));

router.get('/setup/:student_id', asyncHandler(async (req, res) => {
  if (req.user.role === 'student' && req.user.ref_id !== req.params.student_id) {
    return fail(res, 403, 'You can only view your own fee setup.');
  }
  const { rows } = await db.query('SELECT * FROM student_fee_setup WHERE student_id = $1', [req.params.student_id]);
  if (!rows[0]) return fail(res, 404, 'No monthly fee has been set for this student yet.');
  return ok(res, rows[0]);
}));

// --- Generate one challan (used when a student is created) ---
router.post('/generate', checkRole('admin'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const missing = requireFields(b, ['student_id']);
  if (missing) return fail(res, 400, missing);
  const month = b.month || MONTHS[new Date().getMonth()];
  const year = Number(b.year) || new Date().getFullYear();
  if (!monthNum(month)) return fail(res, 400, 'Month must be a full month name, e.g. December.');
  const { rows } = await db.query('SELECT student_id, name, class FROM students WHERE student_id = $1', [b.student_id]);
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  const { row, reason } = await generateChallan(rows[0], month, year);
  if (!row) return fail(res, 400, reason || 'Challan could not be generated.');
  return res.status(201).json({ success: true, message: `Challan ${row.challan_no} generated.`, data: row });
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
  return ok(res, withDisplayStatus(rows[0]));
}));

// Printable challan: the voucher row + the student's roll/class + the
// after-due-date total. Students may only open their own challans.
router.get('/:id/challan', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM fees WHERE fee_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Fee voucher not found.');
  const fee = withDisplayStatus(rows[0]);
  if (req.user.role === 'student' && fee.student_id !== req.user.ref_id) {
    return fail(res, 403, 'You can only view your own challans.');
  }
  const { rows: srows } = await db.query(
    'SELECT student_id, name, roll_no, class FROM students WHERE student_id = $1', [fee.student_id]);
  const student = srows[0] || { student_id: fee.student_id, name: fee.student_name, roll_no: '', class: fee.class_name };
  return ok(res, {
    challan: fee,
    student,
    month_short: monthShort(fee.month),
    after_due_total: num(fee.total_amount) + num(fee.late_fee || LATE_FEE),
  });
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
