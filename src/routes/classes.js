// Classes: section-wise Create/Edit Class modal (Class Information /
// Class Incharge). Grade Level runs Mont 1, Mont 2, Nursery, Prep,
// Class 1 … Class 8 (Sofia, 2026-12-23); classes created earlier with
// another grade value keep it until changed. The Class Teacher dropdown
// lists every teacher; the chosen teacher is the class incharge
// (class_teacher_id + name sync).
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, pageParams } = require('../utils');
const { ownClassWhere, resolveTeacherId } = require('../teacherScope');

const router = express.Router();
router.use(verifyToken);

const GRADES = ['Mont 1', 'Mont 2', 'Nursery', 'Prep', 'Class 1', 'Class 2',
  'Class 3', 'Class 4', 'Class 5', 'Class 6', 'Class 7', 'Class 8'];
const STATUSES = ['active', 'inactive'];

// List/details rows carry the incharge teacher, live student count and the
// subjects assigned to the class — no dummy numbers anywhere.
const SELECT = `
  SELECT c.*,
         COALESCE(t.name, c.class_teacher) AS class_teacher,
         t.photo AS teacher_photo,
         t.specialization AS teacher_specialization,
         t.phone AS teacher_phone
    FROM classes c
    LEFT JOIN teachers t ON t.teacher_id = c.class_teacher_id`;

// Attach live student counts + assigned subject names (real data only).
async function enrich(rows) {
  if (!rows.length) return rows;
  const students = (await db.query('SELECT class, class_id FROM students')).rows;
  const subjects = (await db.query('SELECT subject_name, class_name, class_id FROM subjects ORDER BY subject_name')).rows;
  for (const c of rows) {
    c.student_count = students.filter((st) => st.class_id === c.class_id || st.class === c.class_name).length;
    c.subjects = subjects
      .filter((sb) => sb.class_id === c.class_id || sb.class_name === c.class_name)
      .map((sb) => sb.subject_name);
    c.subject_count = c.subjects.length;
  }
  return rows;
}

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
  const name = clean(body.class_name !== undefined ? body.class_name : existing && existing.class_name);
  if (!name) return { error: 'Class name is required.' };
  data.class_name = name;

  const grade = clean(body.grade_level !== undefined ? body.grade_level : existing && existing.grade_level);
  if (!grade) return { error: 'Grade level is required.' };
  // New/changed grades must be in GRADES; an unchanged legacy value
  // (e.g. "10" from before) stays valid so old classes remain editable.
  const legacyKept = existing && String(existing.grade_level) === grade;
  if (!GRADES.includes(grade) && !legacyKept) {
    return { error: `Grade level must be one of: ${GRADES.join(', ')}.` };
  }
  data.grade_level = grade;

  data.section = clean(body.section !== undefined ? body.section : existing && existing.section) || 'A';

  const capacityRaw = body.capacity !== undefined ? body.capacity
    : (body.max_students !== undefined ? body.max_students
      : existing && (existing.capacity || existing.max_students));
  const capacity = capacityRaw === undefined || capacityRaw === null || capacityRaw === ''
    ? 30 : parseInt(capacityRaw, 10);
  if (!Number.isFinite(capacity) || capacity < 1 || capacity > 200) {
    return { error: 'Capacity must be between 1 and 200.' };
  }
  data.capacity = capacity;
  data.max_students = capacity;

  data.academic_year = body.academic_year !== undefined ? clean(body.academic_year)
    : (existing ? existing.academic_year : null);
  data.room_number = body.room_number !== undefined ? clean(body.room_number)
    : (existing ? existing.room_number : null);
  data.notes = body.notes !== undefined ? clean(body.notes)
    : (existing ? existing.notes : null);

  const status = (clean(body.status) || (existing && existing.status) || 'active').toLowerCase();
  if (!STATUSES.includes(status)) return { error: 'Status must be Active or Inactive.' };
  data.status = status;

  // Class incharge: teacher id from the all-teachers dropdown.
  const teacherRaw = body.class_teacher_id !== undefined ? body.class_teacher_id : body.teacher_id;
  if (teacherRaw !== undefined) {
    const teacherId = intOrNull(teacherRaw);
    if (Number.isNaN(teacherId)) return { error: 'Please choose a valid class teacher.' };
    if (teacherId !== null) {
      const { rows } = await db.query('SELECT teacher_id, name FROM teachers WHERE teacher_id = $1', [teacherId]);
      if (!rows[0]) return { error: 'Selected class teacher does not exist.' };
      data.class_teacher_id = rows[0].teacher_id;
      data.class_teacher = rows[0].name;
    } else {
      data.class_teacher_id = null;
      data.class_teacher = clean(body.class_teacher);
    }
  } else if (existing) {
    data.class_teacher_id = existing.class_teacher_id;
    data.class_teacher = existing.class_teacher;
  }

  return { data };
}

async function nameTaken(name, exceptId) {
  const { rows } = await db.query(
    'SELECT class_id FROM classes WHERE LOWER(class_name) = LOWER($1) AND class_id <> $2',
    [name, exceptId || 0]);
  return !!rows[0];
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  // Teacher scope: only classes they are incharge of or lecture in.
  if (req.user.role === 'teacher') {
    where.push(ownClassWhere(params, await resolveTeacherId(req.user)));
  }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(c.class_name ILIKE $${params.length} OR c.grade_level ILIKE $${params.length}
                 OR COALESCE(t.name, c.class_teacher) ILIKE $${params.length})`);
  }
  if (req.query.grade_level) {
    params.push(req.query.grade_level);
    where.push(`c.grade_level = $${params.length}`);
  }
  if (req.query.status) {
    params.push(String(req.query.status).toLowerCase());
    where.push(`COALESCE(c.status, 'active') = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(
    `SELECT COUNT(*)::int AS total FROM classes c
       LEFT JOIN teachers t ON t.teacher_id = c.class_teacher_id ${w}`, params);
  const { rows } = await db.query(
    `${SELECT} ${w} ORDER BY c.class_name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  return res.json({
    success: true, data: await enrich(rows),
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const params = [req.params.id];
  let scope = '';
  if (req.user.role === 'teacher') {
    scope = ` AND ${ownClassWhere(params, await resolveTeacherId(req.user))}`;
  }
  const { rows } = await db.query(`${SELECT} WHERE c.class_id = $1${scope}`, params);
  if (!rows[0]) return fail(res, 404, 'Class not found.');
  return ok(res, (await enrich(rows))[0]);
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { error, data } = await normalize(req.body || {}, null);
  if (error) return fail(res, 400, error);
  if (await nameTaken(data.class_name, 0)) {
    return fail(res, 400, `Class "${data.class_name}" already exists.`);
  }
  const cols = Object.keys(data);
  const { rows } = await db.query(
    `INSERT INTO classes (${cols.join(', ')})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING class_id`,
    cols.map((c) => data[c]));
  const full = await db.query(`${SELECT} WHERE c.class_id = $1`, [rows[0].class_id]);
  return res.status(201).json({ success: true, message: 'Class created successfully.', data: (await enrich(full.rows))[0] });
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const existing = (await db.query('SELECT * FROM classes WHERE class_id = $1', [req.params.id])).rows[0];
  if (!existing) return fail(res, 404, 'Class not found.');
  const { error, data } = await normalize(req.body || {}, existing);
  if (error) return fail(res, 400, error);
  if (await nameTaken(data.class_name, existing.class_id)) {
    return fail(res, 400, `Class "${data.class_name}" already exists.`);
  }
  const cols = Object.keys(data);
  await db.query(
    `UPDATE classes SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE class_id = $${cols.length + 1}`,
    [...cols.map((c) => data[c]), existing.class_id]);
  // Students/subjects store the class name as text too — keep it in sync on rename.
  if (data.class_name !== existing.class_name) {
    await db.query('UPDATE students SET class = $1 WHERE class = $2', [data.class_name, existing.class_name]);
    await db.query('UPDATE subjects SET class_name = $1 WHERE class_name = $2', [data.class_name, existing.class_name]);
  }
  const full = await db.query(`${SELECT} WHERE c.class_id = $1`, [existing.class_id]);
  return ok(res, (await enrich(full.rows))[0]);
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const existing = (await db.query('SELECT * FROM classes WHERE class_id = $1', [req.params.id])).rows[0];
  if (!existing) return fail(res, 404, 'Class not found.');
  const { rows } = await db.query(
    'SELECT COUNT(*)::int AS n FROM students WHERE class_id = $1 OR class = $2',
    [existing.class_id, existing.class_name]);
  if (rows[0].n > 0) {
    return fail(res, 400,
      `Class ${existing.class_name} still has ${rows[0].n} student(s). Move them to another class before deleting.`);
  }
  await db.query('DELETE FROM classes WHERE class_id = $1', [existing.class_id]);
  return ok(res, { message: 'Class deleted successfully.' });
}));

module.exports = router;
module.exports.GRADES = GRADES;
