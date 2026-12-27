const express = require('express');
const db = require('../db');
const { verifyToken, checkRole, scopeStudent } = require('../auth');
const { ok, fail, asyncHandler, pageParams, requireFields, buildUpdate } = require('../utils');
const cardToken = require('../cardToken');
const { notifyRoles } = require('../notifications');

const router = express.Router();
router.use(verifyToken, scopeStudent);

// roll_no is deliberately NOT updatable: it is generated once at admission
// (LA-0001, LA-0002, …) and printed on the ID card / encoded in its QR.
const ALLOWED = ['name', 'first_name', 'last_name', 'class', 'class_id', 'parent_name', 'contact', 'email', 'address', 'gender', 'dob', 'blood_group', 'admission_date', 'previous_school', 'father_occupation', 'mother_name', 'emergency_contact', 'photo', 'session', 'status', 'b_form_number', 'documents', 'emergency_contact_name', 'emergency_contact_address', 'pickup_person_name', 'pickup_person_contact', 'notes'];

const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MAX_PHOTO_BYTES = 500 * 1024;
// Uploaded documents (B-Form scans etc.): images + PDF, stored as a JSON
// array of {name,type,data_url} in students.documents. Limits keep the
// whole request inside the 2 MB JSON body limit even with a photo attached.
const MAX_DOCUMENTS = 5;
const MAX_DOCUMENT_BYTES = 500 * 1024;
const MAX_DOCUMENTS_TOTAL_CHARS = 1400000; // sum of data_url lengths
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const TEXT_LIMITS = { first_name: 100, last_name: 100, b_form_number: 50,
  emergency_contact_name: 100, emergency_contact_address: 500,
  pickup_person_name: 100, pickup_person_contact: 50, notes: 2000 };

const cleanText = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());

// Keep students.name = "First Last" (list / ID card / challan use it) while
// also storing the split. Accepts first_name/last_name, or a lone name
// (split on the first space) for older callers.
function normalizeName(b, existing) {
  let first = cleanText(b.first_name);
  let last = cleanText(b.last_name);
  if (first === null && last === null && cleanText(b.name)) {
    const parts = cleanText(b.name).split(/\s+/);
    first = parts[0];
    last = parts.slice(1).join(' ') || null;
  } else if (existing && (b.first_name !== undefined || b.last_name !== undefined)) {
    if (b.first_name === undefined) first = existing.first_name || null;
    if (b.last_name === undefined) last = existing.last_name || null;
  }
  const name = [first, last].filter(Boolean).join(' ') || cleanText(b.name);
  return { first_name: first, last_name: last, name };
}

// Validate + normalize the documents payload. Returns { value } where value
// is the JSON string to store (null when empty), or { error }.
function normalizeDocuments(input) {
  if (input === undefined) return { value: undefined };
  if (input === null || input === '') return { value: null };
  let docs = input;
  if (typeof docs === 'string') {
    try { docs = JSON.parse(docs); } catch { return { error: 'Documents could not be read. Please choose the files again.' }; }
  }
  if (!Array.isArray(docs)) return { error: 'Documents could not be read. Please choose the files again.' };
  if (docs.length > MAX_DOCUMENTS) return { error: `Please upload at most ${MAX_DOCUMENTS} documents.` };
  const out = [];
  let totalChars = 0;
  for (const d of docs) {
    const name = cleanText(d && d.name);
    const type = d && d.type;
    const dataUrl = d && d.data_url;
    if (!name || !DOCUMENT_TYPES.includes(type) || typeof dataUrl !== 'string') {
      return { error: 'Documents must be images (JPEG, PNG, WebP) or PDF files.' };
    }
    const m = new RegExp(`^data:${type.replace('/', '\\/')};base64,([A-Za-z0-9+/=]+)$`).exec(dataUrl);
    if (!m) return { error: `Document "${name}" could not be read. Please choose it again.` };
    if (Math.floor(m[1].length * 3 / 4) > MAX_DOCUMENT_BYTES) {
      return { error: `Document "${name}" is too large (max 500 KB each). Please choose a smaller file.` };
    }
    totalChars += dataUrl.length;
    out.push({ name: name.slice(0, 150), type, data_url: dataUrl });
  }
  if (totalChars > MAX_DOCUMENTS_TOTAL_CHARS) {
    return { error: 'Documents are too large together. Please remove one or choose smaller files.' };
  }
  return { value: out.length ? JSON.stringify(out) : null };
}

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
  for (const [f, max] of Object.entries(TEXT_LIMITS)) {
    if (b[f] && String(b[f]).length > max) return `Please shorten the ${f.replace(/_/g, ' ')} (max ${max} characters).`;
  }
  if (b.documents !== undefined) {
    const docs = normalizeDocuments(b.documents);
    if (docs.error) return docs.error;
  }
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
  if (row && (role === 'admin' || role === 'coordinator' || role === 'teacher')) {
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
    `SELECT id, student_id, name, first_name, last_name, class, class_id, roll_no, parent_name, contact, email, address, gender, dob, blood_group, admission_date, previous_school, father_occupation, mother_name, emergency_contact, photo, session, b_form_number, emergency_contact_name, emergency_contact_address, pickup_person_name, pickup_person_contact, notes, status, created_at, updated_at FROM students ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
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
router.get('/:id/card-token', checkRole('admin', 'coordinator', 'teacher'), asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT student_id, roll_no FROM students WHERE student_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, {
    student_id: rows[0].student_id,
    roll_no: rows[0].roll_no,
    qr_payload: cardToken.sign(rows[0].student_id, rows[0].roll_no),
  });
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  // roll_no is generated by the server (LA-####) — never required from the form.
  // The form sends first_name/last_name; name is combined from them.
  const b = req.body || {};
  const nameParts = normalizeName(b);
  if (!nameParts.name) return fail(res, 400, 'Missing required fields: name');
  const missing = requireFields(b, ['class', 'parent_name', 'contact']);
  if (missing) return fail(res, 400, missing);
  const invalid = validateProfile(b);
  if (invalid) return fail(res, 400, invalid);
  const clean = cleanText;
  const documents = normalizeDocuments(b.documents).value ?? null;
  // Retry with a fresh roll number if two admissions race for the same one
  // (the partial unique index on LA rolls makes the loser fail with 23505).
  for (let attempt = 0; attempt < 5; attempt++) {
    const rollNo = await nextRollNo();
    try {
      const { rows } = await db.query(
        `INSERT INTO students (name, first_name, last_name, class, class_id, roll_no, parent_name, contact, email, address, gender, dob, blood_group, admission_date, previous_school, father_occupation, mother_name, emergency_contact, photo, session, status, b_form_number, documents, emergency_contact_name, emergency_contact_address, pickup_person_name, pickup_person_contact, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28) RETURNING *`,
        [nameParts.name, nameParts.first_name, nameParts.last_name, b.class, b.class_id || null, rollNo, String(b.parent_name).trim(), String(b.contact).trim(),
         clean(b.email), clean(b.address), b.gender || 'Male', b.dob || null, clean(b.blood_group), b.admission_date || null,
         clean(b.previous_school), clean(b.father_occupation), clean(b.mother_name), clean(b.emergency_contact),
         b.photo || null, clean(b.session), b.status || 'active',
         clean(b.b_form_number), documents, clean(b.emergency_contact_name), clean(b.emergency_contact_address),
         clean(b.pickup_person_name), clean(b.pickup_person_contact), clean(b.notes)]
      );
      await notifyRoles(['admin', 'coordinator'], {
        type: 'student_created', icon: 'fa-user-graduate',
        title: `New student admitted: ${rows[0].name}`,
        message: `${rows[0].student_id} — ${rows[0].class}, roll ${rows[0].roll_no}.`,
        url: { admin: '/admin/students.html', coordinator: '/coordinator/students.html' },
        entityType: 'student', entityId: rows[0].student_id,
        dedupeKey: `student-created-${rows[0].student_id}`, excludeUserId: req.user.id,
      });
      return res.status(201).json({ success: true, message: 'Student created successfully.', data: withCardPayload(rows[0], req.user.role) });
    } catch (e) {
      if (e.code === '23505' && attempt < 4) continue; // roll race — take the next number
      if (e.code === '23505') return fail(res, 400, 'Could not assign a roll number. Please try saving again.');
      if (e.code === '23514') return fail(res, 400, 'One of the values is not allowed (check gender and status).');
      throw e;
    }
  }
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const invalid = validateProfile(req.body || {});
  if (invalid) return fail(res, 400, invalid);
  const body = { ...(req.body || {}) };
  // Blank optional inputs clear the stored value instead of saving ''.
  for (const f of ['email', 'address', 'dob', 'blood_group', 'admission_date', 'mother_name', 'emergency_contact', 'photo', 'session', 'last_name', 'b_form_number', 'emergency_contact_name', 'emergency_contact_address', 'pickup_person_name', 'pickup_person_contact', 'notes']) {
    if (body[f] === '') body[f] = null;
  }
  // Documents: only touched when sent — editing without touching them
  // preserves the stored files. Sent array/string is stored as JSON text.
  if (body.documents !== undefined) body.documents = normalizeDocuments(body.documents).value;
  // Name split: keep name/first_name/last_name in sync whichever was sent.
  if (body.first_name !== undefined || body.last_name !== undefined || body.name !== undefined) {
    let existing = null;
    if ((body.first_name === undefined) !== (body.last_name === undefined)) {
      const cur = await db.query('SELECT first_name, last_name FROM students WHERE student_id = $1', [req.params.id]);
      existing = cur.rows[0] || null;
    }
    const parts = normalizeName(body, existing);
    if (!parts.name) return fail(res, 400, 'Please enter the student first name.');
    body.name = parts.name;
    body.first_name = parts.first_name;
    body.last_name = parts.last_name;
  }
  const { sets, values } = buildUpdate(body, ALLOWED);
  if (!sets.length) return fail(res, 400, 'No changes provided.');
  values.push(req.params.id);
  const { rowCount } = await db.query(`UPDATE students SET ${sets.join(', ')}, updated_at = NOW() WHERE student_id = $${values.length}`, values);
  if (!rowCount) return fail(res, 404, 'Student not found.');
  return ok(res, { message: 'Student updated successfully.' });
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM students WHERE student_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Student not found.');
  return ok(res, { message: 'Student deleted successfully.' });
}));

router.put('/:id/toggle-status', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE students SET status = CASE WHEN status='active' THEN 'inactive' ELSE 'active' END, updated_at = NOW()
     WHERE student_id = $1 RETURNING status`, [req.params.id]
  );
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, { message: `Student status updated to ${rows[0].status}.`, newStatus: rows[0].status });
}));

module.exports = router;
