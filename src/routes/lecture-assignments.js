// Assign Classes to Teachers — lecture system (Sofia, 2026-12-23).
// Every class has 8 lectures. Lecture 1 is ALWAYS taken by the Class
// Incharge, so assignments here cover Lectures 2-8 only: "this teacher
// takes the second lecture of that subject in that class".
// Rules enforced server-side:
//   - lecture_no must be 2-8 (1 is reserved for the Class Incharge)
//   - one assignment per class + lecture number
//   - a teacher cannot take the same lecture number in two classes
//     (they would be in two classrooms at the same time)
const express = require('express');
const db = require('../db');
const { verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler } = require('../utils');
const { resolveTeacherId } = require('../teacherScope');

const router = express.Router();
router.use(verifyToken);

// List/details rows carry joined real names (class, subject, teacher)
// plus the class incharge, who owns Lecture 1 in the schedule view.
const SELECT = `
  SELECT la.*,
         c.class_name, c.grade_level, c.section,
         c.class_teacher_id AS incharge_id,
         COALESCE(it.name, c.class_teacher) AS incharge_name,
         it.photo AS incharge_photo,
         it.specialization AS incharge_specialization,
         s.subject_name, s.subject_code,
         t.name AS teacher_name, t.photo AS teacher_photo,
         t.specialization AS teacher_specialization
    FROM lecture_assignments la
    JOIN classes c ON c.class_id = la.class_id
    JOIN subjects s ON s.subject_id = la.subject_id
    JOIN teachers t ON t.teacher_id = la.teacher_id
    LEFT JOIN teachers it ON it.teacher_id = c.class_teacher_id`;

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
  const pick = (key) => (body[key] !== undefined ? body[key] : existing && existing[key]);

  const classId = intOrNull(pick('class_id'));
  if (classId === null || Number.isNaN(classId)) return { error: 'Please choose a class.' };
  const cls = (await db.query('SELECT class_id, class_name FROM classes WHERE class_id = $1', [classId])).rows[0];
  if (!cls) return { error: 'Selected class does not exist.' };

  const lectureRaw = pick('lecture_no');
  const lectureNo = intOrNull(lectureRaw);
  if (lectureNo === null || Number.isNaN(lectureNo)) return { error: 'Please choose a lecture number.' };
  if (lectureNo === 1) {
    return { error: 'Lecture 1 is reserved for the Class Incharge. Assignments start from Lecture 2.' };
  }
  if (lectureNo < 2 || lectureNo > 8) {
    return { error: 'Lecture number must be between 2 and 8. A class has 8 lectures in total.' };
  }

  const subjectId = intOrNull(pick('subject_id'));
  if (subjectId === null || Number.isNaN(subjectId)) return { error: 'Please choose a subject.' };
  const subject = (await db.query('SELECT subject_id, subject_name FROM subjects WHERE subject_id = $1', [subjectId])).rows[0];
  if (!subject) return { error: 'Selected subject does not exist.' };

  const teacherId = intOrNull(pick('teacher_id'));
  if (teacherId === null || Number.isNaN(teacherId)) return { error: 'Please choose a teacher.' };
  const teacher = (await db.query('SELECT teacher_id, name FROM teachers WHERE teacher_id = $1', [teacherId])).rows[0];
  if (!teacher) return { error: 'Selected teacher does not exist.' };

  const exceptId = existing ? existing.lecture_assignment_id : 0;

  // One assignment per class + lecture.
  const dup = (await db.query(
    `SELECT la.lecture_assignment_id FROM lecture_assignments la
      WHERE la.class_id = $1 AND la.lecture_no = $2 AND la.lecture_assignment_id <> $3`,
    [classId, lectureNo, exceptId])).rows[0];
  if (dup) {
    return { error: `Lecture ${lectureNo} is already assigned in ${cls.class_name}. Edit that assignment or choose another lecture.` };
  }

  // A teacher cannot be in two classes for the same lecture number.
  const conflict = (await db.query(
    `SELECT c.class_name FROM lecture_assignments la
       JOIN classes c ON c.class_id = la.class_id
      WHERE la.teacher_id = $1 AND la.lecture_no = $2
        AND la.class_id <> $3 AND la.lecture_assignment_id <> $4`,
    [teacherId, lectureNo, classId, exceptId])).rows[0];
  if (conflict) {
    return { error: `${teacher.name} already takes Lecture ${lectureNo} in ${conflict.class_name}. A teacher cannot take the same lecture in two classes.` };
  }

  return {
    data: {
      class_id: classId,
      lecture_no: lectureNo,
      subject_id: subjectId,
      teacher_id: teacherId,
      notes: body.notes !== undefined ? clean(body.notes) : (existing ? existing.notes : null),
    },
  };
}

router.get('/', asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 500));
  const offset = (page - 1) * limit;
  const where = [];
  const params = [];
  // Teacher scope: only their own lecture assignments.
  if (req.user.role === 'teacher') {
    const tid = await resolveTeacherId(req.user);
    if (!tid) where.push('FALSE');
    else { params.push(tid); where.push(`la.teacher_id = $${params.length}`); }
  }
  if (req.query.class_id) {
    params.push(parseInt(req.query.class_id, 10));
    where.push(`la.class_id = $${params.length}`);
  }
  if (req.query.teacher_id) {
    params.push(parseInt(req.query.teacher_id, 10));
    where.push(`la.teacher_id = $${params.length}`);
  }
  if (req.query.subject_id) {
    params.push(parseInt(req.query.subject_id, 10));
    where.push(`la.subject_id = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where.push(`(c.class_name ILIKE $${params.length} OR s.subject_name ILIKE $${params.length}
                 OR s.subject_code ILIKE $${params.length} OR t.name ILIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(
    `SELECT COUNT(*)::int AS total FROM lecture_assignments la
       JOIN classes c ON c.class_id = la.class_id
       JOIN subjects s ON s.subject_id = la.subject_id
       JOIN teachers t ON t.teacher_id = la.teacher_id ${w}`, params);
  const { rows } = await db.query(
    `${SELECT} ${w} ORDER BY c.class_name, la.lecture_no
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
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
    const tid = await resolveTeacherId(req.user);
    if (!tid) scope = ' AND FALSE';
    else { params.push(tid); scope = ` AND la.teacher_id = $${params.length}`; }
  }
  const { rows } = await db.query(`${SELECT} WHERE la.lecture_assignment_id = $1${scope}`, params);
  if (!rows[0]) return fail(res, 404, 'Lecture assignment not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { error, data } = await normalize(req.body || {}, null);
  if (error) return fail(res, 400, error);
  const { rows } = await db.query(
    `INSERT INTO lecture_assignments (class_id, lecture_no, subject_id, teacher_id, notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING lecture_assignment_id`,
    [data.class_id, data.lecture_no, data.subject_id, data.teacher_id, data.notes]);
  const full = await db.query(`${SELECT} WHERE la.lecture_assignment_id = $1`, [rows[0].lecture_assignment_id]);
  return res.status(201).json({ success: true, message: 'Lecture assigned successfully.', data: full.rows[0] });
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const existing = (await db.query(
    'SELECT * FROM lecture_assignments WHERE lecture_assignment_id = $1', [req.params.id])).rows[0];
  if (!existing) return fail(res, 404, 'Lecture assignment not found.');
  const { error, data } = await normalize(req.body || {}, existing);
  if (error) return fail(res, 400, error);
  await db.query(
    `UPDATE lecture_assignments
        SET class_id = $1, lecture_no = $2, subject_id = $3, teacher_id = $4,
            notes = $5, updated_at = NOW()
      WHERE lecture_assignment_id = $6`,
    [data.class_id, data.lecture_no, data.subject_id, data.teacher_id, data.notes,
      existing.lecture_assignment_id]);
  const full = await db.query(`${SELECT} WHERE la.lecture_assignment_id = $1`, [existing.lecture_assignment_id]);
  return ok(res, full.rows[0]);
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const existing = (await db.query(
    'SELECT lecture_assignment_id FROM lecture_assignments WHERE lecture_assignment_id = $1',
    [req.params.id])).rows[0];
  if (!existing) return fail(res, 404, 'Lecture assignment not found.');
  await db.query('DELETE FROM lecture_assignments WHERE lecture_assignment_id = $1',
    [existing.lecture_assignment_id]);
  return ok(res, { message: 'Lecture assignment deleted successfully.' });
}));

module.exports = router;
