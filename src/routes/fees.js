const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields } = require('../utils');
const { notifyStudent, notifyRoles } = require('../notifications');
async function notifyFeeVoucher(row, actorId) {
  const amount = Number(row.total_amount || row.amount || 0).toLocaleString();
  await notifyStudent(row.student_id, {
    type: 'fee_voucher', icon: 'fa-file-invoice',
    title: `Fee voucher ${row.challan_no || ''} created`,
    message: `${row.month} ${row.year} — PKR ${amount}. Due ${String(row.due_date || '').slice(0, 10)}.`,
    url: '/student/fees.html', entityType: 'fee', entityId: row.fee_id,
    dedupeKey: `fee-voucher-${row.fee_id}`,
  });
  await notifyRoles(['admin', 'coordinator'], {
    type: 'fee_voucher', icon: 'fa-file-invoice',
    title: `Fee voucher created — ${row.student_name || row.student_id}`,
    message: `${row.challan_no || ''} ${row.month} ${row.year} — PKR ${amount}.`,
    url: { admin: '/admin/fees.html', coordinator: '/coordinator/fees.html' },
    entityType: 'fee', entityId: row.fee_id,
    dedupeKey: `fee-voucher-mgr-${row.fee_id}`, excludeUserId: actorId,
  });
}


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
db.query(`ALTER TABLE fees ADD COLUMN IF NOT EXISTS notes TEXT`).catch(() => {});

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
  // Tuition fee only — other fee heads are no longer charged.
  const heads = num(setup.tuition_fee);
  if (heads <= 0) return { row: null, reason: 'fee setup is zero' };
  const existing = await db.query(
    'SELECT fee_id FROM fees WHERE student_id = $1 AND month = $2 AND year = $3',
    [student.student_id, month, year]);
  if (existing.rows[0]) return { row: null, reason: 'challan already exists for this month' };
  // Arrears = total of this student's still-unpaid vouchers from earlier months.
  const targetNum = monthNum(month);
  const unpaid = await db.query(
    `SELECT month, year, amount, tuition_fee FROM fees WHERE student_id = $1 AND status IN ('Pending','Overdue')`,
    [student.student_id]);
  let arrears = 0;
  unpaid.rows.forEach((f) => {
    const m = monthNum(f.month);
    if (m && (f.year < year || (f.year === year && m < targetNum))) arrears += num(f.tuition_fee || f.amount);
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
         VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,'Pending',$10,0,0,0,NULL,0,$11,$12)
         RETURNING *`,
        [challanNo, student.student_id, student.name || null, student.class || null, month, year,
         heads, total, dueDate,
         num(setup.tuition_fee),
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
  return verifyToken(req, res, () => checkRole('admin', 'coordinator')(req, res, next));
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
  for (const row of created) await notifyFeeVoucher(row, req.user && req.user.id);
  return res.json({ success: true, message: `Generated ${generated} challan(s) for ${month} ${year}.`, data: { month, year, generated, skipped, created } });
}));

router.use(verifyToken);

// --- Fee vouchers ---
router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  const add = (sql, val) => { params.push(val); where.push(sql.replace('?', `$${params.length}`)); };
  if (req.user.role === 'student' && req.user.ref_id) add('f.student_id = ?', req.user.ref_id);
  if (req.query.student_id) add('f.student_id = ?', req.query.student_id);
  if (req.query.month) add('f.month = ?', req.query.month);
  if (req.query.year) add('f.year = ?', Number(req.query.year));
  if (req.query.class_name) add('f.class_name = ?', req.query.class_name);
  // Status filter matches what the UI shows: a Pending voucher past its
  // due date is Overdue (display status), so filter on that, not raw rows.
  const statusQ = String(req.query.status || '');
  if (statusQ === 'Paid') where.push(`f.status = 'Paid'`);
  else if (statusQ === 'Overdue') { params.push(todayISO()); where.push(`f.status = 'Pending' AND f.due_date IS NOT NULL AND f.due_date < $${params.length}`); }
  else if (statusQ === 'Pending') { params.push(todayISO()); where.push(`f.status = 'Pending' AND (f.due_date IS NULL OR f.due_date >= $${params.length})`); }
  if (req.query.search) {
    const q = `%${req.query.search}%`;
    params.push(q, q, q);
    where.push(`(f.student_name ILIKE $${params.length - 2} OR f.student_id ILIKE $${params.length - 1} OR COALESCE(f.challan_no, '') ILIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM fees f LEFT JOIN students s ON s.student_id = f.student_id`;
  const total = await db.query(`SELECT COUNT(*)::int AS total ${from} ${w}`, params);
  const rows = await db.query(
    `SELECT f.*, s.photo AS student_photo, s.roll_no AS student_roll_no, s.class AS student_class
     ${from} ${w} ORDER BY f.created_at DESC, f.fee_id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  return res.json({ success: true, data: rows.rows.map(withDisplayStatus), pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  // Computed in JS (display Overdue = Pending past due date) — portable
  // and consistent with the list/report status the UI shows.
  const { rows } = await db.query('SELECT status, due_date, total_amount, amount, fine_amount FROM fees');
  const today = todayISO();
  const d = {
    total: rows.length, total_vouchers: rows.length,
    paid_count: 0, pending_count: 0, overdue_count: 0,
    collected: 0, pending_amount: 0, overdue_amount: 0, fines_collected: 0,
  };
  rows.forEach((f) => {
    const st = withDisplayStatus({ ...f }).status;
    const amt = num(f.total_amount || f.amount);
    if (st === 'Paid') { d.paid_count += 1; d.collected += amt; d.fines_collected += num(f.fine_amount); }
    else if (st === 'Overdue') { d.overdue_count += 1; d.overdue_amount += amt; }
    else { d.pending_count += 1; d.pending_amount += amt; }
  });
  // Back-compat keys older pages read.
  d.pending = d.pending_amount + d.overdue_amount;
  d.overdue = d.overdue_count;
  return ok(res, d);
}));

// Preview for the Create Fee Voucher modal: the student's saved tuition,
// arrears from earlier unpaid months, duplicate check and default due date.
router.get('/preview', asyncHandler(async (req, res) => {
  const studentId = req.query.student_id;
  const month = req.query.month || MONTHS[new Date().getMonth()];
  const year = Number(req.query.year) || new Date().getFullYear();
  if (!studentId) return fail(res, 400, 'student_id is required.');
  if (!monthNum(month)) return fail(res, 400, 'Month must be a full month name, e.g. December.');
  const { rows: srows } = await db.query(
    'SELECT student_id, name, class, roll_no, photo FROM students WHERE student_id = $1', [studentId]);
  if (!srows[0]) return fail(res, 404, 'Student not found.');
  const setup = (await db.query('SELECT tuition_fee FROM student_fee_setup WHERE student_id = $1', [studentId])).rows[0];
  const targetNum = monthNum(month);
  const unpaid = await db.query(
    `SELECT month, year, amount, tuition_fee FROM fees WHERE student_id = $1 AND status IN ('Pending','Overdue')`,
    [studentId]);
  let arrears = 0;
  unpaid.rows.forEach((f) => {
    const m = monthNum(f.month);
    if (m && (f.year < year || (f.year === year && m < targetNum))) arrears += num(f.tuition_fee || f.amount);
  });
  const existing = (await db.query(
    'SELECT fee_id, challan_no, status FROM fees WHERE student_id = $1 AND month = $2 AND year = $3',
    [studentId, month, year])).rows[0] || null;
  return ok(res, {
    student: srows[0],
    month, year,
    tuition_fee: setup ? num(setup.tuition_fee) : null,
    arrears,
    due_date: `${year}-${String(targetNum).padStart(2, '0')}-10`,
    late_fee: LATE_FEE,
    existing,
  });
}));

// --- Per-student monthly fee setup (tuition fee only) ---
// Only tuition_fee is accepted and stored. Any other fee fields sent by an
// old client are ignored (not an error, not stored). The other columns stay
// in the table with their old values untouched — they are simply unused now.
router.post('/setup', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const missing = requireFields(b, ['student_id']);
  if (missing) return fail(res, 400, missing);
  const tuition = num(b.tuition_fee);
  if (tuition < 0) {
    return fail(res, 400, 'Fee amounts cannot be negative.');
  }
  const exists = await db.query('SELECT student_id FROM student_fee_setup WHERE student_id = $1', [b.student_id]);
  try {
    let row;
    if (exists.rows[0]) {
      const r = await db.query(
        `UPDATE student_fee_setup SET tuition_fee=$2, updated_at=NOW()
         WHERE student_id=$1 RETURNING *`,
        [b.student_id, tuition]);
      row = r.rows[0];
    } else {
      const r = await db.query(
        `INSERT INTO student_fee_setup (student_id, tuition_fee)
         VALUES ($1,$2) RETURNING *`,
        [b.student_id, tuition]);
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
router.post('/generate', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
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
  await notifyFeeVoucher(row, req.user.id);
  return res.status(201).json({ success: true, message: `Challan ${row.challan_no} generated.`, data: row });
}));

// --- Fee structure ---
router.get('/structure/list', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM fee_structure ORDER BY year DESC, class_name');
  return ok(res, rows);
}));
router.post('/structure', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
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

// Manual Create Fee Voucher (admin modal). Tuition-only: total is
// tuition + arrears (+ an optional fine the admin typed). Arrears default
// to the tuition of earlier unpaid months when the client does not send
// an explicit value. Challan number FV-YY-MM-NNNN like generated ones.
router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const missing = requireFields(b, ['student_id', 'month', 'year']);
  if (missing) return fail(res, 400, missing);
  const tuition = num(b.tuition_fee !== undefined ? b.tuition_fee : b.amount);
  if (!(tuition > 0)) return fail(res, 400, 'Tuition fee must be greater than 0.');
  if (!monthNum(b.month)) return fail(res, 400, 'Month must be a full month name, e.g. December.');
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail(res, 400, 'Year must be a valid year, e.g. 2026.');
  const fine = num(b.fine_amount);
  if (fine < 0) return fail(res, 400, 'Fine cannot be negative.');
  const { rows: srows } = await db.query(
    'SELECT student_id, name, class FROM students WHERE student_id = $1', [b.student_id]);
  if (!srows[0]) return fail(res, 404, 'Student not found.');
  const existing = (await db.query(
    'SELECT fee_id, challan_no FROM fees WHERE student_id = $1 AND month = $2 AND year = $3',
    [b.student_id, b.month, year])).rows[0];
  if (existing) {
    return fail(res, 400, `A fee voucher already exists for this student for ${b.month} ${year}${existing.challan_no ? ' (' + existing.challan_no + ')' : ''}.`);
  }
  let arrears;
  if (b.arrears !== undefined && b.arrears !== null && b.arrears !== '') {
    arrears = num(b.arrears);
    if (arrears < 0) return fail(res, 400, 'Arrears cannot be negative.');
  } else {
    const targetNum = monthNum(b.month);
    const unpaid = await db.query(
      `SELECT month, year, amount, tuition_fee FROM fees WHERE student_id = $1 AND status IN ('Pending','Overdue')`,
      [b.student_id]);
    arrears = 0;
    unpaid.rows.forEach((f) => {
      const m = monthNum(f.month);
      if (m && (f.year < year || (f.year === year && m < targetNum))) arrears += num(f.tuition_fee || f.amount);
    });
  }
  const total = tuition + arrears + fine;
  const dueDate = b.due_date || `${year}-${String(monthNum(b.month)).padStart(2, '0')}-10`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const challanNo = await nextChallanNo(b.month, year);
    try {
      const { rows } = await db.query(
        `INSERT INTO fees (challan_no, student_id, student_name, class_name, month, year,
           amount, fine_amount, total_amount, due_date, payment_method, status,
           tuition_fee, arrears, late_fee, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Pending',$7,$12,$13,$14) RETURNING *`,
        [challanNo, b.student_id, b.student_name || srows[0].name || null,
         b.class_name || srows[0].class || null, b.month, year,
         tuition, fine, total, dueDate, b.payment_method || 'Cash',
         arrears, LATE_FEE, b.notes || null]
      );
      await notifyFeeVoucher(rows[0], req.user.id);
      return res.status(201).json({ success: true, message: `Fee voucher ${challanNo} created.`, data: rows[0] });
    } catch (e) {
      if (e.code === '23505' && attempt < 2) continue; // challan_no race — retry
      if (e.code === '23505') return fail(res, 400, 'A voucher for this student, month and year already exists.');
      if (e.code === '23503') return fail(res, 400, 'That student does not exist.');
      throw e;
    }
  }
  return fail(res, 400, 'Fee voucher could not be created. Please try again.');
}));

// Record a real payment: creates a payment_transactions row and marks the
// voucher Paid. This is what "record payment" means — not just a status flip.
router.post('/:id/pay', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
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
  await notifyStudent(fee.rows[0].student_id, {
    type: 'fee_paid', icon: 'fa-circle-check',
    title: 'Fee payment received',
    message: `${fee.rows[0].challan_no || 'Voucher'} (${fee.rows[0].month} ${fee.rows[0].year}) — PKR ${Number(amount).toLocaleString()} paid. Thank you.`,
    url: '/student/fees.html', entityType: 'fee', entityId: req.params.id,
    dedupeKey: `fee-paid-${req.params.id}`,
  });
  await notifyRoles(['admin', 'coordinator'], {
    type: 'fee_paid', icon: 'fa-circle-check',
    title: `Fee paid — ${fee.rows[0].student_name || fee.rows[0].student_id}`,
    message: `${fee.rows[0].challan_no || ''} ${fee.rows[0].month} ${fee.rows[0].year} — PKR ${Number(amount).toLocaleString()}.`,
    url: { admin: '/admin/fees.html', coordinator: '/coordinator/fees.html' },
    entityType: 'fee', entityId: req.params.id,
    dedupeKey: `fee-paid-mgr-${req.params.id}`, excludeUserId: req.user.id,
  });
  return res.status(201).json({ success: true, message: 'Payment recorded successfully.', data: rows[0] });
}));

router.get('/:id/payments', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM payment_transactions WHERE fee_id = $1 ORDER BY paid_at DESC', [req.params.id]);
  return ok(res, rows);
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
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

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM fees WHERE fee_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Fee voucher not found.');
  return ok(res, { message: 'Fee voucher deleted successfully.' });
}));
