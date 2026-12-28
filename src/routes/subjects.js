// Subjects: section-wise Add/Edit Subject modal (Subject Information /
// Assignment). Class + teacher are real foreign keys chosen from dropdowns;
// names are kept in sync for lists that read the denormalized columns.
// Credit Hours was removed from the UI (Sofia, 2026-12-23): the column stays
// for old rows but is no longer required or shown; new rows store 0.
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams } = require('../utils');
const { ownSubjectWhere, resolveTeacherId } = require('../teacherScope');

const router = express.Router();
router.use(verifyToken);

const TYPES = ['Core', 'Elective'];
const STATUSES = ['active', 'inactive'];

const SELECT = `
  SELECT s.*,
         COALESCE(c.class_name, s.class_name) AS class_name,
         COALESCE(t.name, s.teacher_name) AS teacher_name,
         t.photo AS teacher_photo,
         t.specialization AS teacher_specialization
    FROM subjects s
    LEFT JOIN classes c ON c.class_id = s.class_id
    LEFT JOIN teachers t ON t.teacher_id = s.teacher_id`;

function clean(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}
function intOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : NaN;
}

async function normalize(body, existing) {
  const data = {};
  const name = clean(body.subject_name !== undefined ? body.subject_name : existing && existing.subject_name);
  const code = clean(body.subject_code !== undefined ? body.subject_code : existing && existing.subject_code);
  if (!name) return { error: 'Subject name is required.' };
  if (!code) return { error: 'Subject code is required.' };
  data.subject_name = name;
  data.subject_code = code;

  const type = clean(body.type) || (existing && existing.type) || 'Core';
  if (!TYPES.includes(type)) return { error: 'Type must be Core or Elective.' };
  data.type = type;

  const status = (clean(body.status) || (existing && existing.status) || 'active').toLowerCase();
  if (!STATUSES.includes(status)) return { error: 'Status must be Active or Inactive.' };
  data.status = status;

  data.description = body.description !== undefined ? clean(body.description)
    : (existing ? existing.description : null);
  data.notes = body.notes !== undefined ? clean(body.notes)
    : (existing ? existing.notes : null);

  if (body.class_id !== undefined) {
    const classId = intOrNull(body.class_id);
    if (Number.isNaN(classId)) return { error: 'Please choose a valid class.' };
    if (classId !== null) {
      const { rows } = await db.query('SELECT class_id, class_name FROM classes WHERE class_id = $1', [classId]);
      if (!rows[0]) return { error: 'Selected class does not exist.' };
      data.class_id = rows[0].class_id;
      data.class_name = rows[0].class_name;
    } else {
      data.class_id = null;
      data.class_name = clean(body.class_name);
    }
  } else if (existing) {
    data.class_id = existing.class_id;
    data.class_name = existing.class_name;
  }

  if (body.teacher_id !== undefined) {
    const teacherId = intOrNull(body.teacher_id);
    if (Number.isNaN(teacherId)) return { error: 'Please choose a valid teacher.' };
    if (teacherId !== null) {
      const { rows } = await db.query('SELECT teacher_id, name FROM teachers WHERE teacher_id = $1', [teacherId]);
      if (!rows[0]) return { error: 'Selected teacher does not exist.' };
      data.teacher_id = rows[0].teacher_id;
      data.teacher_name = rows[0].name;
    } else {
      data.teacher_id = null;
      data.teacher_name = clean(body.teacher_name);
    }
  } else if (existing) {
    data.teacher_id = existing.teacher_id;
    data.teacher_name = existing.teacher_name;
  }

  return { data };
}

async function codeTaken(code, exceptId) {
  const { rows } = await db.query(
    'SELECT subject_id FROM subjects WHERE LOWER(subject_code) = LOWER($1) AND subject_id <> $2',
    [code, exceptId || 0]);
  return !!rows[0];
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  // Teacher scope: only subjects assigned to them (directly or by lecture).
  if (req.user.role === 'teacher') {
    where.push(ownSubjectWhere(params, await resolveTeacherId(req.user)));
  }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(s.subject_name ILIKE $${params.length} OR s.subject_code ILIKE $${params.length}
                 OR COALESCE(t.name, s.teacher_name) ILIKE $${params.length}
                 OR COALESCE(c.class_name, s.class_name) ILIKE $${params.length})`);
  }
  if (req.query.class_id) {
    params.push(parseInt(req.query.class_id, 10) || 0);
    where.push(`s.class_id = $${params.length}`);
  }
  if (req.query.type) {
    params.push(req.query.type);
    where.push(`s.type = $${params.length}`);
  }
  if (req.query.status) {
    params.push(String(req.query.status).toLowerCase());
    where.push(`COALESCE(s.status, 'active') = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(
    `SELECT COUNT(*)::int AS total FROM subjects s
       LEFT JOIN classes c ON c.class_id = s.class_id
       LEFT JOIN teachers t ON t.teacher_id = s.teacher_id ${w}`, params);
  const { rows } = await db.query(
    `${SELECT} ${w} ORDER BY s.subject_name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  return res.json({
    success: true, data: rows,
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const params = [req.params.id];
  let scope = '';
  if (req.user.role === 'teacher') {
    scope = ` AND ${ownSubjectWhere(params, await resolveTeacherId(req.user))}`;
  }
  const { rows } = await db.query(`${SELECT} WHERE s.subject_id = $1${scope}`, params);
  if (!rows[0]) return fail(res, 404, 'Subject not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { error, data } = await normalize(req.body || {}, null);
  if (error) return fail(res, 400, error);
  if (await codeTaken(data.subject_code, 0)) {
    return fail(res, 400, `Subject code "${data.subject_code}" is already used by another subject.`);
  }
  const cols = Object.keys(data);
  const { rows } = await db.query(
    `INSERT INTO subjects (${cols.join(', ')}, credit_hours)
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, 0) RETURNING subject_id`,
    cols.map((c) => data[c]));
  const full = await db.query(`${SELECT} WHERE s.subject_id = $1`, [rows[0].subject_id]);
  return res.status(201).json({ success: true, message: 'Subject created successfully.', data: full.rows[0] });
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const existing = (await db.query('SELECT * FROM subjects WHERE subject_id = $1', [req.params.id])).rows[0];
  if (!existing) return fail(res, 404, 'Subject not found.');
  const { error, data } = await normalize(req.body || {}, existing);
  if (error) return fail(res, 400, error);
  if (await codeTaken(data.subject_code, existing.subject_id)) {
    return fail(res, 400, `Subject code "${data.subject_code}" is already used by another subject.`);
  }
  const cols = Object.keys(data);
  await db.query(
    `UPDATE subjects SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE subject_id = $${cols.length + 1}`,
    [...cols.map((c) => data[c]), existing.subject_id]);
  const full = await db.query(`${SELECT} WHERE s.subject_id = $1`, [existing.subject_id]);
  return ok(res, full.rows[0]);
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM subjects WHERE subject_id = $1', [req.params.id]);
  if (!rowCount) return fail(res, 404, 'Subject not found.');
  return ok(res, { message: 'Subject deleted successfully.' });
}));

module.exports = router;
