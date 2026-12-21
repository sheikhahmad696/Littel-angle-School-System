const express = require('express');
const db = require('../db');
const { verifyToken, checkRole, scopeStudent } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields, buildUpdate } = require('../utils');
const cardToken = require('../cardToken');

const router = express.Router();
router.use(verifyToken, scopeStudent);

// roll_no is deliberately NOT updatable: it is generated once at admission
// (LA-0001, LA-0002, …) and printed on the ID card / encoded in its QR.
const ALLOWED = ['name', 'class', 'class_id', 'parent_name', 'contact', 'email', 'address', 'gender', 'dob', 'blood_group', 'admission_date', 'previous_school', 'father_occupation', 'mother_name', 'emergency_contact', 'photo', 'session', 'status'];

const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MAX_PHOTO_BYTES = 500 * 1024;

// Validate the optional profile fields shared by create + edit.
// Returns an error message string, or null when everything is fine.
function validateProfile(b) {
  if (b.gender && !GENDERS.includes(b.gender)) return 'Gender must be Male, Female or Other.';
  if (b.blood_group && !BLOOD_GROUPS.includes(b.blood_group)) return 'Please choose a valid blood group.';
  if (b.session && !/^\d{4}-\d{4}$/.test(String(b.session).trim())) return 'Session must look like 2026-2027.';
  for (const f of ['dob', 'admission_date']) {
    if (b[f] && Number.isNaN(Date.parse(b[f]))) return `Please enter a valid ${f === 'dob' ? 'date of birth' : 'admission date'}.`;
  }
  if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email).trim())) return 'Please enter a valid email address.';
  if (b.photo) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.photo));
    if (!m) return 'Student photo must be a JPEG, PNG or WebP image.';
    const bytes = Math.floor(m[2].length * 3 / 4);
    if (bytes > MAX_PHOTO_BYTES) return 'Student photo is too large (max 500 KB). Please choose a smaller photo.';
  }
  return null;
}

// Next auto roll number: LA-0001, LA-0002, … continuing after the highest
// existing LA number. Hand-typed legacy rolls (804, 12345, …) are ignored
// and never renumbered.
async function nextRollNo() {
  const { rows } = await db.query(
    `SELECT roll_no FROM students WHERE roll_no LIKE 'LA-%'`
  );
  let max = 0;
  for (const r of rows) {
    const m = /^LA-(\d+)$/.exec(r.roll_no || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const n = max + 1;
  return 'LA-' + String(n).padStart(4, '0');
}

function withCardPayload(row, role) {
  if (row && (role === 'admin' || role === 'teacher')) {
    row.qr_payload = cardToken.sign(row.student_id, row.roll_no);
  }
  return row;
}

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
  return ok(res, withCardPayload(rows[0], req.user.role));
}));

// Signed QR payload for the printed ID card (admin/teacher only — students
// must not be able to mint their own attendance QR).
router.get('/:id/card-token', checkRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT student_id, roll_no FROM students WHERE student_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, {
    student_id: rows[0].student_id,
    roll_no: rows[0].roll_no,
    qr_payload: cardToken.sign(rows[0].student_id, rows[0].roll_no),
  });
}));

router.post('/', checkRole('admin'), asyncHandler(async (req, res) => {
  // roll_no is generated by the server (LA-####) — never required from the form.
  const missing = requireFields(req.body || {}, ['name', 'class', 'parent_name', 'contact']);
  if (missing) return fail(res, 400, missing);
  const b = req.body;
  const invalid = validateProfile(b);
  if (invalid) return fail(res, 400, invalid);
  const clean = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
  // Retry with a fresh roll number if two admissions race for the same one
  // (the partial unique index on LA rolls makes the loser fail with 23505).
  for (let attempt = 0; attempt < 5; attempt++) {
    const rollNo = await nextRollNo();
    try {
      const { rows } = await db.query(
        `INSERT INTO students (name, class, class_id, roll_no, parent_name, contact, email, address, gender, dob, blood_group, admission_date, previous_school, father_occupation, mother_name, emergency_contact, photo, session, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
        [String(b.name).trim(), b.class, b.class_id || null, rollNo, String(b.parent_name).trim(), String(b.contact).trim(),
         clean(b.email), clean(b.address), b.gender || 'Male', b.dob || null, clean(b.blood_group), b.admission_date || null,
         clean(b.previous_school), clean(b.father_occupation), clean(b.mother_name), clean(b.emergency_contact),
         b.photo || null, clean(b.session), b.status || 'active']
      );
      return res.status(201).json({ success: true, message: 'Student created successfully.', data: withCardPayload(rows[0], req.user.role) });
    } catch (e) {
      if (e.code === '23505' && attempt < 4) continue; // roll race — take the next number
      if (e.code === '23505') return fail(res, 400, 'Could not assign a roll number. Please try saving again.');
      if (e.code === '23514') return fail(res, 400, 'One of the values is not allowed (check gender and status).');
      throw e;
    }
  }
}));

router.put('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const invalid = validateProfile(req.body || {});
  if (invalid) return fail(res, 400, invalid);
  const body = { ...(req.body || {}) };
  // Blank optional inputs clear the stored value instead of saving ''.
  for (const f of ['email', 'address', 'dob', 'blood_group', 'admission_date', 'mother_name', 'emergency_contact', 'photo', 'session']) {
    if (body[f] === '') body[f] = null;
  }
  const { sets, values } = buildUpdate(body, ALLOWED);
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
