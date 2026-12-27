const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { verifyToken, checkRole, hashPassword } = require('../auth');
const { ok, fail, asyncHandler, pageParams, buildUpdate } = require('../utils');
const { resolveTeacherId } = require('../teacherScope');
const { notifyTeacher, notifyRoles } = require('../notifications');

const router = express.Router();
router.use(verifyToken);

// Section-wise teacher form (Personal / Education / Emergency / Admin).
// teachers.name stays the combined "First Last" used by lists, payroll,
// subjects and classes; first_name/last_name store the split.
const ALLOWED = ['name', 'first_name', 'last_name', 'guardian_name', 'email', 'phone',
  'qualification', 'specialization', 'joining_date', 'salary', 'status', 'department',
  'address', 'gender', 'cnic', 'photo', 'documents', 'emergency_contact',
  'emergency_contact_name', 'emergency_contact_address', 'role', 'notes'];

// Role field removed from the teacher modal (Sofia, 2026-12-23): new teachers
// default to 'teacher' (teacher portal); editing without a role preserves the
// existing teachers.role + linked login role. The API still accepts a valid
// role for back-compat: Admin gets the admin portal; Coordinator and Teacher
// both sign in to the teacher portal (users.role only knows admin/teacher).
const TEACHER_ROLES = ['admin', 'coordinator', 'teacher'];
const loginRoleFor = (role) => (role === 'admin' ? 'admin' : 'teacher');
const STATUSES = ['active', 'inactive', 'on-leave'];
const GENDERS = ['Male', 'Female', 'Other'];

const MAX_PHOTO_BYTES = 500 * 1024;
// Uploaded documents (degrees, CNIC scans etc.): images + PDF, stored as a
// JSON array of {name,type,data_url} — same rules as student documents.
const MAX_DOCUMENTS = 5;
const MAX_DOCUMENT_BYTES = 500 * 1024;
const MAX_DOCUMENTS_TOTAL_CHARS = 1400000;
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const TEXT_LIMITS = { first_name: 100, last_name: 100, guardian_name: 100, cnic: 30,
  emergency_contact_name: 100, emergency_contact_address: 500, notes: 2000 };

const cleanText = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());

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

function validateTeacher(b, { creating }) {
  if (creating) {
    if (!cleanText(b.first_name) && !cleanText(b.name)) return 'Please enter the teacher first name.';
    if (!cleanText(b.email)) return 'Please enter the email address (this is the login username).';
    if (!cleanText(b.phone)) return 'Please enter the contact number.';
    // Emergency name + number required, matching the student form.
    if (!cleanText(b.emergency_contact_name)) return 'Please enter the emergency contact name.';
    if (!cleanText(b.emergency_contact)) return 'Please enter the emergency contact number.';
  }
  if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email).trim())) return 'Please enter a valid email address.';
  if (b.gender && !GENDERS.includes(b.gender)) return 'Gender must be Male, Female or Other.';
  if (b.status && !STATUSES.includes(String(b.status).toLowerCase().replace(/\s+/g, '-'))) return 'Status must be Active, Inactive or On Leave.';
  if (b.role && !TEACHER_ROLES.includes(String(b.role).toLowerCase())) return 'Role must be Admin, Coordinator or Teacher.';
  if (b.joining_date && Number.isNaN(Date.parse(b.joining_date))) return 'Please enter a valid joining date.';
  if (b.salary !== undefined && b.salary !== null && b.salary !== '' && Number.isNaN(Number(b.salary))) return 'Salary must be a number.';
  for (const [f, max] of Object.entries(TEXT_LIMITS)) {
    if (b[f] && String(b[f]).length > max) return `Please shorten the ${f.replace(/_/g, ' ')} (max ${max} characters).`;
  }
  if (b.documents !== undefined) {
    const docs = normalizeDocuments(b.documents);
    if (docs.error) return docs.error;
  }
  if (b.photo) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.photo));
    if (!m) return 'Teacher photo must be a JPEG, PNG or WebP image.';
    if (Math.floor(m[2].length * 3 / 4) > MAX_PHOTO_BYTES) return 'Teacher photo is too large (max 500 KB). Please choose a smaller photo.';
  }
  const pw = b.portal_password;
  if (pw && String(pw).length < 8) return 'Portal password must be at least 8 characters.';
  return null;
}

function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (n) => chars[n % chars.length]).join('');
}

// The linked login for a teacher: ref_id 'T<id>' (set at creation) or the
// teacher's email (older accounts created before ref_id was stored).
async function findLogin(teacher) {
  const { rows } = await db.query(
    'SELECT * FROM users WHERE ref_id = $1 OR email = $2 OR username = $2 ORDER BY (ref_id = $1) DESC LIMIT 1',
    ['T' + teacher.teacher_id, teacher.email]
  );
  return rows[0] || null;
}

async function adminCount() {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'admin'`);
  return rows[0].total;
}

// Columns for the list: everything except the heavy documents payload
// (photo stays — the list avatar needs it, same as students).
const LIST_COLUMNS = `teacher_id, name, first_name, last_name, guardian_name, email, phone,
  qualification, specialization, joining_date, salary, status, department, address,
  gender, cnic, photo, emergency_contact, emergency_contact_name,
  emergency_contact_address, role, notes, created_at, updated_at`;

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  // Teacher scope: a teacher login only ever sees their own record.
  if (req.user.role === 'teacher') {
    const tid = await resolveTeacherId(req.user);
    if (!tid) where.push('FALSE');
    else { params.push(tid); where.push(`teacher_id = $${params.length}`); }
  }
  if (req.query.status) { params.push(req.query.status); where.push(`status = $${params.length}`); }
  if (req.query.department) { params.push(req.query.department); where.push(`department = $${params.length}`); }
  if (req.query.search) { params.push(`%${req.query.search}%`); where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM teachers ${w}`, params);
  const rows = await db.query(`SELECT ${LIST_COLUMNS} FROM teachers ${w} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
  const teachers = rows.rows;
  if (teachers.length) {
    // Real subjects / classes / attendance for the list — '—' in the UI
    // when a teacher has none. Never invented.
    const ids = teachers.map((t) => t.teacher_id);
    const [subjects, classes, attendance] = await Promise.all([
      db.query('SELECT teacher_id, subject_name FROM subjects WHERE teacher_id = ANY($1::int[]) ORDER BY subject_name', [ids]),
      db.query('SELECT class_teacher_id, class_name FROM classes WHERE class_teacher_id = ANY($1::int[]) ORDER BY class_name', [ids]),
      db.query(`SELECT ref_id, COUNT(*)::int AS total, COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0)::int AS present
                FROM attendance WHERE type = 'teacher' GROUP BY ref_id`),
    ]);
    const byTeacher = (list, key, val) => list.reduce((acc, r) => {
      (acc[r[key]] = acc[r[key]] || []).push(r[val]); return acc;
    }, {});
    const subjBy = byTeacher(subjects.rows, 'teacher_id', 'subject_name');
    const classBy = byTeacher(classes.rows, 'class_teacher_id', 'class_name');
    const attBy = {};
    for (const r of attendance.rows) attBy[String(r.ref_id)] = r;
    for (const t of teachers) {
      t.subjects = subjBy[t.teacher_id] || [];
      t.classes = classBy[t.teacher_id] || [];
      const att = attBy['T' + t.teacher_id] || attBy[String(t.teacher_id)];
      t.attendance_percent = att && att.total > 0 ? Math.round(100 * att.present / att.total) : null;
    }
  }
  return res.json({ success: true, data: teachers, pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  if (req.user.role === 'teacher') {
    const tid = await resolveTeacherId(req.user);
    if (!tid) return ok(res, { total: 0, active: 0 });
    const { rows } = await db.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='active')::int AS active
         FROM teachers WHERE teacher_id = $1`, [tid]);
    return ok(res, rows[0]);
  }
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='active')::int AS active FROM teachers`);
  return ok(res, rows[0]);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  if (req.user.role === 'teacher') {
    const tid = await resolveTeacherId(req.user);
    if (!tid || String(tid) !== String(req.params.id)) {
      return fail(res, 404, 'Teacher not found.');
    }
  }
  const { rows } = await db.query('SELECT * FROM teachers WHERE teacher_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Teacher not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  // A coordinator may create teachers, but never an admin/coordinator login.
  if (req.user.role !== 'admin' && b.role && ['admin', 'coordinator'].includes(String(b.role).toLowerCase())) {
    return fail(res, 403, 'Only an admin can create an admin or coordinator account.');
  }
  const invalid = validateTeacher(b, { creating: true });
  if (invalid) return fail(res, 400, invalid);
  const nameParts = normalizeName(b);
  const email = String(b.email).trim();
  const role = String(b.role || 'teacher').toLowerCase();
  // Portal Password: use the one Sofia typed, or auto-generate (returned
  // once in this response so the success popup can show it, like students).
  const generated = !b.portal_password;
  const password = generated ? generatePassword() : String(b.portal_password);
  const existingLogin = await db.query('SELECT id FROM users WHERE email = $1 OR username = $1', [email]);
  if (existingLogin.rows[0]) return fail(res, 400, 'A login with that email already exists. Use a different email for this teacher.');
  let teacher;
  try {
    const { rows } = await db.query(
      `INSERT INTO teachers (name, first_name, last_name, guardian_name, email, phone, qualification,
         specialization, joining_date, salary, status, department, address, gender, cnic, photo,
         documents, emergency_contact, emergency_contact_name, emergency_contact_address, role, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *`,
      [nameParts.name, nameParts.first_name, nameParts.last_name, cleanText(b.guardian_name), email,
       String(b.phone).trim(), cleanText(b.qualification), cleanText(b.specialization),
       b.joining_date || null, b.salary === '' || b.salary == null ? 50000 : Number(b.salary),
       String(b.status || 'active').toLowerCase().replace(/\s+/g, '-'), cleanText(b.department) || 'General',
       cleanText(b.address), b.gender || 'Male', cleanText(b.cnic), b.photo || null,
       normalizeDocuments(b.documents).value ?? null, cleanText(b.emergency_contact),
       cleanText(b.emergency_contact_name), cleanText(b.emergency_contact_address), role, cleanText(b.notes)]
    );
    teacher = rows[0];
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A teacher with that email already exists.');
    throw e;
  }
  try {
    await db.query(
      `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6, TRUE)`,
      [email, email, await hashPassword(password), loginRoleFor(role), nameParts.name, 'T' + teacher.teacher_id]
    );
  } catch (e) {
    // Roll the teacher back so a failed login never leaves a half-account.
    await db.query('DELETE FROM teachers WHERE teacher_id = $1', [teacher.teacher_id]);
    if (e.code === '23505') return fail(res, 400, 'A login with that email already exists. Use a different email for this teacher.');
    throw e;
  }
  await notifyTeacher(teacher.teacher_id, {
    type: 'welcome', icon: 'fa-chalkboard-user',
    title: 'Welcome to The Little Angel School System',
    message: 'Your teacher account is ready. Please change your password on first sign-in.',
    url: '/teacher/teacher-dashboard.html', entityType: 'teacher', entityId: teacher.teacher_id,
    dedupeKey: `teacher-welcome-${teacher.teacher_id}`,
  });
  await notifyRoles(['admin', 'coordinator'], {
    type: 'teacher_created', icon: 'fa-chalkboard-user',
    title: `New teacher added: ${teacher.name}`,
    message: `${teacher.department || 'General'}${teacher.specialization ? ' — ' + teacher.specialization : ''}.`,
    url: { admin: '/admin/teachers.html', coordinator: '/coordinator/teachers.html' },
    entityType: 'teacher', entityId: teacher.teacher_id,
    dedupeKey: `teacher-created-${teacher.teacher_id}`, excludeUserId: req.user.id,
  });
  const data = { ...teacher, username: email };
  if (generated) data.generated_password = password;
  return res.status(201).json({ success: true, message: 'Teacher added successfully.', data });
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const b = { ...(req.body || {}) };
  const invalid = validateTeacher(b, { creating: false });
  if (invalid) return fail(res, 400, invalid);
  const { rows: existingRows } = await db.query('SELECT * FROM teachers WHERE teacher_id = $1', [req.params.id]);
  const existing = existingRows[0];
  if (!existing) return fail(res, 404, 'Teacher not found.');

  const newRole = b.role !== undefined ? String(b.role).toLowerCase() : (existing.role || 'teacher');
  const login = await findLogin(existing);
  // A coordinator may edit ordinary teachers, but cannot promote one to
  // admin/coordinator, nor edit (incl. password-reset) a teacher who holds
  // an admin/coordinator role or login — that would be a takeover path.
  if (req.user.role !== 'admin' && (
    ['admin', 'coordinator'].includes(newRole) && b.role !== undefined ||
    ['admin', 'coordinator'].includes(String(existing.role || '').toLowerCase()) ||
    (login && ['admin', 'coordinator'].includes(login.role))
  )) {
    return fail(res, 403, 'Only an admin can manage admin or coordinator accounts.');
  }
  // Last-admin guard: demoting the only admin login would lock Sofia out.
  if (login && login.role === 'admin' && loginRoleFor(newRole) !== 'admin' && (await adminCount()) <= 1) {
    return fail(res, 400, 'This is the only admin login, so its role cannot be changed. Make another teacher Admin first.');
  }

  if (b.documents !== undefined) b.documents = normalizeDocuments(b.documents).value;
  if (b.first_name !== undefined || b.last_name !== undefined || b.name !== undefined) {
    const parts = normalizeName(b, existing);
    b.first_name = parts.first_name;
    b.last_name = parts.last_name;
    b.name = parts.name;
  }
  if (b.status !== undefined) b.status = String(b.status).toLowerCase().replace(/\s+/g, '-');
  if (b.role !== undefined) b.role = newRole;
  if (b.salary === '') b.salary = null;
  const { sets, values } = buildUpdate(b, ALLOWED);
  if (sets.length) {
    values.push(req.params.id);
    try {
      await db.query(`UPDATE teachers SET ${sets.join(', ')}, updated_at = NOW() WHERE teacher_id = $${values.length}`, values);
    } catch (e) {
      if (e.code === '23505') return fail(res, 400, 'A teacher with that email already exists.');
      throw e;
    }
  }

  // Keep the linked login in sync: email (username), role and — only when a
  // new Portal Password was typed — the password. Blank password = unchanged.
  if (login) {
    const newEmail = b.email !== undefined ? String(b.email).trim() : existing.email;
    const loginSets = [];
    const loginValues = [];
    const push = (col, val) => { loginValues.push(val); loginSets.push(`${col} = $${loginValues.length}`); };
    if (newEmail !== login.email) { push('email', newEmail); push('username', newEmail); }
    if (loginRoleFor(newRole) !== login.role) push('role', loginRoleFor(newRole));
    if (b.name !== undefined && b.name !== login.name) push('name', b.name);
    if (b.portal_password) {
      push('password', await hashPassword(String(b.portal_password)));
      push('must_change_password', true);
    }
    if (loginSets.length) {
      loginValues.push(login.id);
      try {
        await db.query(`UPDATE users SET ${loginSets.join(', ')} WHERE id = $${loginValues.length}`, loginValues);
      } catch (e) {
        if (e.code === '23505') return fail(res, 400, 'A login with that email already exists.');
        throw e;
      }
    }
  } else if (b.portal_password) {
    // No login yet (legacy teacher): create one with the typed password.
    const email = b.email !== undefined ? String(b.email).trim() : existing.email;
    try {
      await db.query(
        `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
         VALUES ($1,$2,$3,$4,$5,$6, TRUE)`,
        [email, email, await hashPassword(String(b.portal_password)), loginRoleFor(newRole),
         b.name || existing.name, 'T' + existing.teacher_id]
      );
    } catch (e) {
      if (e.code === '23505') return fail(res, 400, 'A login with that email already exists.');
      throw e;
    }
  }
  const { rows } = await db.query('SELECT * FROM teachers WHERE teacher_id = $1', [req.params.id]);
  return ok(res, { message: 'Teacher updated successfully.', teacher: rows[0] });
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM teachers WHERE teacher_id = $1', [req.params.id]);
  const existing = rows[0];
  if (!existing) return fail(res, 404, 'Teacher not found.');
  const login = await findLogin(existing);
  if (req.user.role !== 'admin' && (
    ['admin', 'coordinator'].includes(String(existing.role || '').toLowerCase()) ||
    (login && ['admin', 'coordinator'].includes(login.role))
  )) {
    return fail(res, 403, 'Only an admin can manage admin or coordinator accounts.');
  }
  if (login && login.role === 'admin' && (await adminCount()) <= 1) {
    return fail(res, 400, 'This teacher holds the only admin login, so it cannot be deleted. Make another teacher Admin first.');
  }
  await db.query('DELETE FROM teachers WHERE teacher_id = $1', [req.params.id]);
  return ok(res, { message: 'Teacher deleted successfully.' });
}));

module.exports = router;
