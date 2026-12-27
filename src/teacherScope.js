// Teacher data scope (2026-12-27): a teacher only sees their own classes
// (class incharge OR a Lectures 2-8 assignment), their own subjects
// (subjects.teacher_id OR a lecture assignment for that subject) and the
// students in those classes. Admin/coordinator are never scoped here.
const db = require('./db');
const { resolveTeacherId } = require('./attendanceAssignment');

async function teacherScope(user) {
  const teacherId = await resolveTeacherId(user);
  if (!teacherId) {
    return { teacherId: null, classIds: [], classNames: [], subjectIds: [] };
  }
  const [classes, subjects] = await Promise.all([
    db.query(
      `SELECT c.class_id, c.class_name FROM classes c
        WHERE c.class_teacher_id = $1
           OR c.class_id IN (SELECT class_id FROM lecture_assignments
                              WHERE teacher_id = $1)`,
      [teacherId]),
    db.query(
      `SELECT s.subject_id FROM subjects s
        WHERE s.teacher_id = $1
           OR s.subject_id IN (SELECT subject_id FROM lecture_assignments
                                WHERE teacher_id = $1)`,
      [teacherId]),
  ]);
  return {
    teacherId,
    classIds: classes.rows.map((r) => Number(r.class_id)),
    classNames: classes.rows.map((r) => r.class_name),
    subjectIds: subjects.rows.map((r) => Number(r.subject_id)),
  };
}

// SQL fragment (with its param pushed) limiting classes alias `c` to the
// teacher's own classes. Returns 'FALSE' when the teacher has no record,
// so an unlinked login sees an honest empty list, never the whole school.
function ownClassWhere(params, teacherId) {
  if (!teacherId) return 'FALSE';
  params.push(teacherId);
  const p = `$${params.length}`;
  return `(c.class_teacher_id = ${p}
    OR c.class_id IN (SELECT class_id FROM lecture_assignments
                       WHERE teacher_id = ${p}))`;
}

function ownSubjectWhere(params, teacherId) {
  if (!teacherId) return 'FALSE';
  params.push(teacherId);
  const p = `$${params.length}`;
  return `(s.teacher_id = ${p}
    OR s.subject_id IN (SELECT subject_id FROM lecture_assignments
                         WHERE teacher_id = ${p}))`;
}

module.exports = { teacherScope, ownClassWhere, ownSubjectWhere, resolveTeacherId };
