const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, requireFields } = require('../utils');
const cardToken = require('../cardToken');
const { assertCanMarkAttendance, todayKarachi: todayPKT, normalizeDate } = require('../attendanceAssignment');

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


// ---- QR ID-card scan -------------------------------------------------------
// POST /api/attendance/scan  { payload }  (admin/teacher)
// payload is either the signed QR text from the student ID card
// (LAS1.<student_id>.<roll_no>.<signature>) or, as a manual fallback when
// the camera cannot be used, a typed roll number (LA-0001) / student ID.
// Marks the student present for today (Asia/Karachi). Scanning the same
// card twice in a day is safe: it returns already_marked=true with the
// student info instead of erroring or creating a duplicate row.
function todayKarachi() {
  // en-CA gives YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

router.post('/scan', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  // Attendance Task: only today's assigned teacher may scan/mark.
  if (!(await assertCanMarkAttendance(req, res, todayPKT()))) return;
  const payload = String((req.body || {}).payload || '').trim();
  if (!payload) return fail(res, 400, 'Scan a student ID card, or type a roll number.');

  let student = null;
  if (cardToken.isCardPayload(payload)) {
    const verified = cardToken.verify(payload);
    if (!verified) return fail(res, 400, 'This QR code is not a valid Little Angel ID card.');
    const { rows } = await db.query(
      'SELECT student_id, name, class, roll_no, photo, status FROM students WHERE student_id = $1',
      [verified.student_id]
    );
    student = rows[0] || null;
    // A genuine card always matches the stored roll; a mismatch means the
    // card was re-issued/edited — refuse rather than mark the wrong child.
    if (student && student.roll_no !== verified.roll_no) {
      return fail(res, 400, 'This ID card no longer matches the student record. Please print a new card.');
    }
  } else {
    // Manual fallback: roll number (LA-0001) or student ID (ST027).
    const { rows } = await db.query(
      `SELECT student_id, name, class, roll_no, photo, status FROM students
        WHERE UPPER(roll_no) = UPPER($1) OR UPPER(student_id) = UPPER($1) LIMIT 1`,
      [payload]
    );
    student = rows[0] || null;
  }
  if (!student) return fail(res, 404, 'No student found for that card / roll number.');
  if (student.status !== 'active') return fail(res, 400, `${student.name} is marked inactive, so attendance was not recorded.`);

  const date = todayKarachi();
  const existing = await db.query(
    `SELECT * FROM attendance WHERE type = 'student' AND ref_id = $1 AND date = $2`,
    [student.student_id, date]
  );
  let alreadyMarked = false;
  if (existing.rows[0] && existing.rows[0].status === 'present') {
    alreadyMarked = true;
  } else if (existing.rows[0]) {
    // Was absent/late/leave — the scan at the gate wins: now present.
    await db.query(
      `UPDATE attendance SET status = 'present', remarks = 'QR scan' WHERE attendance_id = $1`,
      [existing.rows[0].attendance_id]
    );
  } else {
    try {
      await db.query(
        `INSERT INTO attendance (type, ref_id, name, class_name, date, status, remarks)
         VALUES ('student', $1, $2, $3, $4, 'present', 'QR scan')`,
        [student.student_id, student.name, student.class, date]
      );
    } catch (e) {
      if (e.code === '23505') alreadyMarked = true; // two scanners raced
      else throw e;
    }
  }

  return ok(res, {
    student: {
      student_id: student.student_id,
      name: student.name,
      class: student.class,
      roll_no: student.roll_no,
      photo: student.photo || null,
    },
    date,
    status: 'present',
    already_marked: alreadyMarked,
    message: alreadyMarked
      ? `${student.name} is already marked present today.`
      : `${student.name} marked present.`,
  });
}));

// Mark one student's attendance. One row per student per day (unique key).
router.post('/students', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['ref_id', 'date', 'status']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  if (!(await assertCanMarkAttendance(req, res, b.date))) return;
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
router.post('/students/bulk', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { date, records } = req.body || {};
  if (!date || !Array.isArray(records) || !records.length) return fail(res, 400, 'Provide a date and a records array.');
  if (!(await assertCanMarkAttendance(req, res, date))) return;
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

router.post('/teachers', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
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

router.put('/students/:id', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  // Editing is marking too: a teacher may edit only on their assigned date.
  if (req.user.role === 'teacher') {
    const { rows } = await db.query(`SELECT date FROM attendance WHERE attendance_id = $1 AND type='student'`, [req.params.id]);
    if (!rows[0]) return fail(res, 404, 'Attendance record not found.');
    if (!(await assertCanMarkAttendance(req, res, normalizeDate(rows[0].date)))) return;
  }
  const { rowCount } = await db.query(`UPDATE attendance SET status = COALESCE($1, status), remarks = COALESCE($2, remarks) WHERE attendance_id = $3 AND type='student'`,
    [req.body.status ?? null, req.body.remarks ?? null, req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance updated successfully.' });
}));

router.delete('/students/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`DELETE FROM attendance WHERE attendance_id = $1 AND type='student'`, [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance deleted successfully.' });
}));

router.put('/teachers/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`UPDATE attendance SET status = COALESCE($1, status), remarks = COALESCE($2, remarks) WHERE attendance_id = $3 AND type='teacher'`, [req.body.status ?? null, req.body.remarks ?? null, req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance updated successfully.' });
}));

router.delete('/teachers/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query(`DELETE FROM attendance WHERE attendance_id = $1 AND type='teacher'`, [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Attendance record not found.');
  return ok(res, { message: 'Attendance deleted successfully.' });
}));

module.exports = router;
