const express = require('express');
const path = require('path');
const db = require('../db');
const { verifyToken, checkRole, scopeStudent } = require('../auth');
const { ok, fail, asyncHandler, pageParams, buildUpdate } = require('../utils');

// ---------------------------------------------------------------------------
// Self-migration — ensures live Neon databases get the new student columns
// and documents table without requiring manual SQL execution (same pattern
// as src/routes/fees.js). Also defined in db/schema.sql for fresh setups.
// ---------------------------------------------------------------------------
const MIGRATIONS = [
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS first_name VARCHAR(50)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS last_name VARCHAR(50)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS b_form_number VARCHAR(25)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS profile_picture TEXT`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(100)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_address TEXT`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS pickup_person_name VARCHAR(100)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS pickup_person_contact VARCHAR(20)`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS notes TEXT`,
  `CREATE TABLE IF NOT EXISTS student_documents (
    document_id SERIAL PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    file_size INT NOT NULL DEFAULT 0,
    file_data TEXT NOT NULL,
    uploaded_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_student_documents_student ON student_documents(student_id)`,
];
for (const sql of MIGRATIONS) {
  db.query(sql).catch(() => {});
}

const router = express.Router();
router.use(verifyToken, scopeStudent);

const ALLOWED = [
  'name', 'first_name', 'last_name', 'class', 'class_id', 'roll_no',
  'parent_name', 'mother_name', 'contact', 'email', 'address',
  'b_form_number', 'profile_picture', 'gender', 'dob', 'blood_group',
  'admission_date', 'previous_school', 'father_occupation',
  'emergency_contact', 'emergency_contact_name', 'emergency_contact_address',
  'pickup_person_name', 'pickup_person_contact', 'notes', 'status',
];

const LIST_COLUMNS = `
  id, student_id, name, first_name, last_name, class, class_id, roll_no,
  parent_name, mother_name, contact, email, address, b_form_number,
  gender, dob, blood_group, admission_date, previous_school, father_occupation,
  emergency_contact, emergency_contact_name, emergency_contact_address,
  pickup_person_name, pickup_person_contact, notes, status,
  created_at, updated_at,
  (profile_picture IS NOT NULL AND profile_picture <> '') AS has_profile_picture
`;

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);
const MAX_PROFILE_PIC_BYTES = 1 * 1024 * 1024; // 1 MB
const MAX_DOC_BYTES = 2 * 1024 * 1024; // 2 MB per file
const MAX_DOCS_PER_STUDENT = 15;

function cleanStr(v, maxLen = 500) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return maxLen ? s.slice(0, maxLen) : s;
}

function sanitizeFileName(name) {
  const base = path.basename(String(name || 'document')).replace(/[^\w.\- ()]/g, '_').trim();
  return (base || 'document').slice(0, 255);
}

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  const base64 = m[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64, 'base64');
  return { mimeType, base64, buffer };
}

function validateProfilePicture(val) {
  if (val === undefined) return { provided: false, value: undefined };
  if (val === null || val === '') return { provided: true, value: null };
  const parsed = parseDataUrl(val);
  if (!parsed) {
    return { error: 'Profile picture must be a valid base64 image data URL.' };
  }
  if (!ALLOWED_IMAGE_MIMES.has(parsed.mimeType)) {
    return { error: 'Profile picture must be JPG, PNG, WEBP, or GIF.' };
  }
  if (parsed.buffer.length === 0 || parsed.buffer.length > MAX_PROFILE_PIC_BYTES) {
    return { error: 'Profile picture must be 1 MB or smaller.' };
  }
  return { provided: true, value: `data:${parsed.mimeType};base64,${parsed.base64}` };
}

function validateDocumentItem(doc) {
  if (!doc || typeof doc !== 'object') return { error: 'Invalid document payload.' };
  const rawData = doc.file_data || doc.data_url || '';
  const parsed = parseDataUrl(rawData);
  if (!parsed) {
    return { error: `Invalid file data for "${doc.file_name || 'document'}".` };
  }
  const declaredMime = String(doc.mime_type || parsed.mimeType).toLowerCase();
  const mimeType = ALLOWED_DOC_MIMES.has(parsed.mimeType)
    ? parsed.mimeType
    : (ALLOWED_DOC_MIMES.has(declaredMime) ? declaredMime : null);
  if (!mimeType) {
    return { error: `Unsupported file type for "${doc.file_name || 'document'}". Allowed: PDF, JPG, PNG, WEBP, GIF, DOC, DOCX, TXT.` };
  }
  if (parsed.buffer.length === 0) {
    return { error: `Document "${doc.file_name || 'document'}" is empty.` };
  }
  if (parsed.buffer.length > MAX_DOC_BYTES) {
    return { error: `Document "${doc.file_name || 'document'}" exceeds the 2 MB limit.` };
  }
  return {
    file_name: sanitizeFileName(doc.file_name),
    mime_type: mimeType,
    file_size: parsed.buffer.length,
    file_data: `data:${mimeType};base64,${parsed.base64}`,
  };
}

function splitName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first_name: null, last_name: null };
  return {
    first_name: parts[0].slice(0, 50),
    last_name: parts.length > 1 ? parts.slice(1).join(' ').slice(0, 50) : null,
  };
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidBForm(bform) {
  return /^[0-9-]{5,25}$/.test(bform);
}

function validateCommonFields(b) {
  if (b.email !== undefined && b.email !== null && String(b.email).trim() !== '') {
    if (!isValidEmail(String(b.email).trim())) return 'Please provide a valid email address.';
  }
  if (b.status !== undefined && b.status !== null && String(b.status).trim() !== '') {
    if (!['active', 'inactive'].includes(String(b.status).trim())) return 'Status must be active or inactive.';
  }
  if (b.b_form_number !== undefined && b.b_form_number !== null && String(b.b_form_number).trim() !== '') {
    if (!isValidBForm(String(b.b_form_number).trim())) return 'B-Form number may contain only digits and hyphens (5–25 characters).';
  }
  return null;
}

async function attachExtrasToList(rows) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.student_id);
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');

  const feeMap = {};
  const docCountMap = {};
  try {
    const fees = await db.query(
      `SELECT student_id, tuition_fee FROM student_fee_setup WHERE student_id IN (${placeholders})`,
      ids
    );
    fees.rows.forEach((f) => { feeMap[f.student_id] = Number(f.tuition_fee || 0); });
  } catch { /* table may not exist yet on an unmigrated db */ }

  try {
    const docs = await db.query(
      `SELECT student_id, COUNT(*)::int AS cnt FROM student_documents WHERE student_id IN (${placeholders}) GROUP BY student_id`,
      ids
    );
    docs.rows.forEach((d) => { docCountMap[d.student_id] = d.cnt; });
  } catch { /* table may not exist yet on an unmigrated db */ }

  return rows.map((r) => ({
    ...r,
    tuition_fee: feeMap[r.student_id] !== undefined ? feeMap[r.student_id] : null,
    doc_count: docCountMap[r.student_id] || 0,
  }));
}

async function getStudentDocumentsMeta(studentId) {
  try {
    const { rows } = await db.query(
      `SELECT document_id, student_id, file_name, mime_type, file_size, uploaded_at
       FROM student_documents WHERE student_id = $1 ORDER BY uploaded_at DESC, document_id DESC`,
      [studentId]
    );
    return rows;
  } catch {
    return [];
  }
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
    where.push(`(
      name ILIKE $${params.length}
      OR COALESCE(first_name, '') ILIKE $${params.length}
      OR COALESCE(last_name, '') ILIKE $${params.length}
      OR student_id ILIKE $${params.length}
      OR parent_name ILIKE $${params.length}
      OR COALESCE(mother_name, '') ILIKE $${params.length}
      OR contact ILIKE $${params.length}
      OR COALESCE(b_form_number, '') ILIKE $${params.length}
      OR COALESCE(emergency_contact_name, '') ILIKE $${params.length}
      OR COALESCE(pickup_person_name, '') ILIKE $${params.length}
    )`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM students ${w}`, params);
  const rows = await db.query(
    `SELECT ${LIST_COLUMNS} FROM students ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  const enriched = await attachExtrasToList(rows.rows);
  return res.json({
    success: true,
    data: enriched,
    pagination: {
      currentPage: page,
      totalPages: Math.ceil(total.rows[0].total / limit),
      totalItems: total.rows[0].total,
      itemsPerPage: limit,
    },
  });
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
  const { rows } = await db.query(
    'SELECT student_id, name, class, parent_name, contact, status FROM students ORDER BY created_at DESC LIMIT $1',
    [limit]
  );
  return ok(res, rows);
}));

router.get('/classes', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT class_name AS class FROM classes ORDER BY class_name');
  return ok(res, rows);
}));

router.get('/:id/photo', asyncHandler(async (req, res) => {
  if (req.studentScope && req.params.id !== req.studentScope) {
    return fail(res, 403, 'You can only view your own photo.');
  }
  const { rows } = await db.query('SELECT profile_picture FROM students WHERE student_id = $1', [req.params.id]);
  if (!rows[0] || !rows[0].profile_picture) {
    return fail(res, 404, 'Profile picture not found.');
  }
  if (req.query.format === 'json') {
    return ok(res, { profile_picture: rows[0].profile_picture });
  }
  const parsed = parseDataUrl(rows[0].profile_picture);
  if (!parsed) return fail(res, 404, 'Profile picture not found.');
  res.setHeader('Content-Type', parsed.mimeType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.send(parsed.buffer);
}));

router.get('/:id/documents', asyncHandler(async (req, res) => {
  if (req.studentScope && req.params.id !== req.studentScope) {
    return fail(res, 403, 'You can only view your own documents.');
  }
  const exists = await db.query('SELECT student_id FROM students WHERE student_id = $1', [req.params.id]);
  if (!exists.rows[0]) return fail(res, 404, 'Student not found.');
  const docs = await getStudentDocumentsMeta(req.params.id);
  return ok(res, docs);
}));

router.post('/:id/documents', checkRole('admin'), asyncHandler(async (req, res) => {
  const exists = await db.query('SELECT student_id FROM students WHERE student_id = $1', [req.params.id]);
  if (!exists.rows[0]) return fail(res, 404, 'Student not found.');

  const body = req.body || {};
  const items = Array.isArray(body.documents)
    ? body.documents
    : (body.file_data ? [body] : []);
  if (!items.length) return fail(res, 400, 'Please provide at least one document to upload.');

  const currentCountRes = await db.query(
    'SELECT COUNT(*)::int AS cnt FROM student_documents WHERE student_id = $1',
    [req.params.id]
  );
  const currentCount = currentCountRes.rows[0] ? currentCountRes.rows[0].cnt : 0;
  if (currentCount + items.length > MAX_DOCS_PER_STUDENT) {
    return fail(res, 400, `A student can have at most ${MAX_DOCS_PER_STUDENT} documents (currently ${currentCount}).`);
  }

  const validated = [];
  for (const item of items) {
    const v = validateDocumentItem(item);
    if (v.error) return fail(res, 400, v.error);
    validated.push(v);
  }

  const inserted = [];
  for (const doc of validated) {
    const { rows } = await db.query(
      `INSERT INTO student_documents (student_id, file_name, mime_type, file_size, file_data)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING document_id, student_id, file_name, mime_type, file_size, uploaded_at`,
      [req.params.id, doc.file_name, doc.mime_type, doc.file_size, doc.file_data]
    );
    inserted.push(rows[0]);
  }
  return res.status(201).json({
    success: true,
    message: `${inserted.length} document(s) uploaded successfully.`,
    data: inserted,
  });
}));

router.get('/:id/documents/:docId', asyncHandler(async (req, res) => {
  if (req.studentScope && req.params.id !== req.studentScope) {
    return fail(res, 403, 'You can only view your own documents.');
  }
  const docId = parseInt(req.params.docId, 10);
  if (!docId) return fail(res, 400, 'Invalid document ID.');
  const { rows } = await db.query(
    `SELECT document_id, student_id, file_name, mime_type, file_size, file_data, uploaded_at
     FROM student_documents WHERE student_id = $1 AND document_id = $2`,
    [req.params.id, docId]
  );
  if (!rows[0]) return fail(res, 404, 'Document not found.');
  const doc = rows[0];
  if (req.query.download === '1') {
    const parsed = parseDataUrl(doc.file_data);
    if (!parsed) return fail(res, 500, 'Stored document data is invalid.');
    res.setHeader('Content-Type', doc.mime_type || parsed.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFileName(doc.file_name)}"`);
    return res.send(parsed.buffer);
  }
  return ok(res, doc);
}));

router.delete('/:id/documents/:docId', checkRole('admin'), asyncHandler(async (req, res) => {
  const docId = parseInt(req.params.docId, 10);
  if (!docId) return fail(res, 400, 'Invalid document ID.');
  const { rowCount } = await db.query(
    'DELETE FROM student_documents WHERE student_id = $1 AND document_id = $2',
    [req.params.id, docId]
  );
  if (!rowCount) return fail(res, 404, 'Document not found.');
  return ok(res, { message: 'Document deleted successfully.' });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  if (req.studentScope && req.params.id !== req.studentScope) {
    return fail(res, 403, 'You can only view your own record.');
  }
  const { rows } = await db.query('SELECT * FROM students WHERE student_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  const student = rows[0];
  student.has_profile_picture = !!(student.profile_picture && student.profile_picture.length);
  student.documents = await getStudentDocumentsMeta(req.params.id);
  try {
    const feeRes = await db.query('SELECT tuition_fee FROM student_fee_setup WHERE student_id = $1', [req.params.id]);
    student.tuition_fee = feeRes.rows[0] ? Number(feeRes.rows[0].tuition_fee || 0) : null;
  } catch {
    student.tuition_fee = null;
  }
  return ok(res, student);
}));

router.post('/', checkRole('admin'), asyncHandler(async (req, res) => {
  const b = req.body || {};

  // Accept either (first_name + optional last_name) OR full name for backward compatibility.
  let firstName = cleanStr(b.first_name, 50);
  let lastName = cleanStr(b.last_name, 50);
  let fullName = cleanStr(b.name, 100);
  if (!fullName && (firstName || lastName)) {
    fullName = [firstName, lastName].filter(Boolean).join(' ').slice(0, 100);
  }
  if (fullName && !firstName) {
    const split = splitName(fullName);
    firstName = split.first_name;
    if (!lastName) lastName = split.last_name;
  }

  const cls = cleanStr(b.class, 20);
  const rollNo = cleanStr(b.roll_no, 20);
  const parentName = cleanStr(b.parent_name, 100);
  const contact = cleanStr(b.contact, 20);

  const missing = [];
  if (!fullName) missing.push('first_name (or name)');
  if (!cls) missing.push('class');
  if (!rollNo) missing.push('roll_no');
  if (!parentName) missing.push('parent_name');
  if (!contact) missing.push('contact');
  if (missing.length) return fail(res, 400, `Missing required fields: ${missing.join(', ')}`);

  const fieldErr = validateCommonFields(b);
  if (fieldErr) return fail(res, 400, fieldErr);

  const pic = validateProfilePicture(b.profile_picture);
  if (pic.error) return fail(res, 400, pic.error);

  let tuitionFee = null;
  if (b.tuition_fee !== undefined && b.tuition_fee !== null && String(b.tuition_fee).trim() !== '') {
    tuitionFee = Number(b.tuition_fee);
    if (!Number.isFinite(tuitionFee) || tuitionFee < 0) {
      return fail(res, 400, 'Tuition fee must be a valid non-negative number.');
    }
  }

  const inlineDocs = Array.isArray(b.documents) ? b.documents : [];
  if (inlineDocs.length > MAX_DOCS_PER_STUDENT) {
    return fail(res, 400, `A student can have at most ${MAX_DOCS_PER_STUDENT} documents.`);
  }
  const validatedDocs = [];
  for (const d of inlineDocs) {
    const v = validateDocumentItem(d);
    if (v.error) return fail(res, 400, v.error);
    validatedDocs.push(v);
  }

  try {
    const { rows } = await db.query(
      `INSERT INTO students (
         name, first_name, last_name, class, class_id, roll_no,
         parent_name, mother_name, contact, email, address, b_form_number, profile_picture,
         gender, dob, blood_group, admission_date, previous_school, father_occupation,
         emergency_contact, emergency_contact_name, emergency_contact_address,
         pickup_person_name, pickup_person_contact, notes, status
       )
       VALUES (
         $1,$2,$3,$4,$5,$6,
         $7,$8,$9,$10,$11,$12,$13,
         $14,$15,$16,$17,$18,$19,
         $20,$21,$22,
         $23,$24,$25,$26
       ) RETURNING *`,
      [
        fullName,
        firstName,
        lastName,
        cls,
        b.class_id || null,
        rollNo,
        parentName,
        cleanStr(b.mother_name, 100),
        contact,
        cleanStr(b.email, 100),
        cleanStr(b.address, 2000),
        cleanStr(b.b_form_number, 25),
        pic.provided ? pic.value : null,
        b.gender || 'Male',
        b.dob || null,
        cleanStr(b.blood_group, 5),
        b.admission_date || null,
        cleanStr(b.previous_school, 200),
        cleanStr(b.father_occupation, 100),
        cleanStr(b.emergency_contact, 20),
        cleanStr(b.emergency_contact_name, 100),
        cleanStr(b.emergency_contact_address, 2000),
        cleanStr(b.pickup_person_name, 100),
        cleanStr(b.pickup_person_contact, 20),
        cleanStr(b.notes, 4000),
        b.status || 'active',
      ]
    );
    const created = rows[0];
    created.has_profile_picture = !!(created.profile_picture && created.profile_picture.length);

    if (tuitionFee !== null && tuitionFee > 0) {
      try {
        await db.query(
          `INSERT INTO student_fee_setup (student_id, tuition_fee) VALUES ($1, $2)
           ON CONFLICT (student_id) DO UPDATE SET tuition_fee = $2, updated_at = NOW()`,
          [created.student_id, tuitionFee]
        );
        created.tuition_fee = tuitionFee;
      } catch { /* fee setup endpoint can handle this separately if needed */ }
    }

    const uploadedDocs = [];
    for (const doc of validatedDocs) {
      const dr = await db.query(
        `INSERT INTO student_documents (student_id, file_name, mime_type, file_size, file_data)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING document_id, student_id, file_name, mime_type, file_size, uploaded_at`,
        [created.student_id, doc.file_name, doc.mime_type, doc.file_size, doc.file_data]
      );
      uploadedDocs.push(dr.rows[0]);
    }
    created.documents = uploadedDocs;

    return res.status(201).json({ success: true, message: 'Student created successfully.', data: created });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A student with that class and roll number (or student ID) already exists.');
    if (e.code === '22P02') return fail(res, 400, 'One or more fields have an invalid format.');
    throw e;
  }
}));

router.put('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const b = { ...(req.body || {}) };
  const fieldErr = validateCommonFields(b);
  if (fieldErr) return fail(res, 400, fieldErr);

  const pic = validateProfilePicture(b.profile_picture);
  if (pic.error) return fail(res, 400, pic.error);
  if (pic.provided) b.profile_picture = pic.value;

  const existingRes = await db.query(
    'SELECT student_id, name, first_name, last_name FROM students WHERE student_id = $1',
    [req.params.id]
  );
  if (!existingRes.rows[0]) return fail(res, 404, 'Student not found.');
  const existing = existingRes.rows[0];

  // Clean optional string fields so blank strings store cleanly as NULL.
  const nullableFields = [
    'first_name', 'last_name', 'mother_name', 'email', 'address', 'b_form_number',
    'blood_group', 'previous_school', 'father_occupation',
    'emergency_contact', 'emergency_contact_name', 'emergency_contact_address',
    'pickup_person_name', 'pickup_person_contact', 'notes',
  ];
  for (const f of nullableFields) {
    if (b[f] !== undefined) b[f] = cleanStr(b[f], f.includes('address') || f === 'notes' ? 4000 : 200);
  }
  const requiredTrimFields = ['name', 'class', 'roll_no', 'parent_name', 'contact'];
  for (const f of requiredTrimFields) {
    if (b[f] !== undefined) {
      const cleaned = cleanStr(b[f], 100);
      if (!cleaned) return fail(res, 400, `Field "${f}" cannot be empty.`);
      b[f] = cleaned;
    }
  }

  // Keep name, first_name, and last_name in sync on update.
  if ((b.first_name !== undefined || b.last_name !== undefined) && b.name === undefined) {
    const fn = b.first_name !== undefined ? b.first_name : existing.first_name;
    const ln = b.last_name !== undefined ? b.last_name : existing.last_name;
    const combined = [fn, ln].filter(Boolean).join(' ').trim().slice(0, 100);
    if (!combined) return fail(res, 400, 'Student name cannot be empty.');
    b.name = combined;
  } else if (b.name !== undefined && b.first_name === undefined && b.last_name === undefined) {
    const split = splitName(b.name);
    b.first_name = split.first_name;
    b.last_name = split.last_name;
  }

  const { sets, values } = buildUpdate(b, ALLOWED);
  if (!sets.length) return fail(res, 400, 'No changes provided.');
  values.push(req.params.id);
  try {
    const { rowCount } = await db.query(
      `UPDATE students SET ${sets.join(', ')}, updated_at = NOW() WHERE student_id = $${values.length}`,
      values
    );
    if (!rowCount) return fail(res, 404, 'Student not found.');
    return ok(res, { message: 'Student updated successfully.' });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A student with that class and roll number already exists.');
    if (e.code === '22P02') return fail(res, 400, 'One or more fields have an invalid format.');
    throw e;
  }
}));

router.delete('/:id', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM students WHERE student_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Student not found.');
  return ok(res, { message: 'Student deleted successfully.' });
}));

router.put('/:id/toggle-status', checkRole('admin'), asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE students SET status = CASE WHEN status='active' THEN 'inactive' ELSE 'active' END, updated_at = NOW()
     WHERE student_id = $1 RETURNING status`,
    [req.params.id]
  );
  if (!rows[0]) return fail(res, 404, 'Student not found.');
  return ok(res, { message: `Student status updated to ${rows[0].status}.`, newStatus: rows[0].status });
}));

module.exports = router;
