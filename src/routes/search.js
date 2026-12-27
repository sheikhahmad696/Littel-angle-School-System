// Global search (2026-12-27): one role-scoped endpoint behind the search
// modal on every portal. Admin/coordinator search the whole school; a
// teacher only their own classes/subjects/students/tasks (and themselves);
// a student only their own record and their class subjects.
const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { ok, asyncHandler } = require('../utils');
const { teacherScope } = require('../teacherScope');

const router = express.Router();
router.use(verifyToken);

const LIMIT = 6;

function linksFor(role) {
  if (role === 'admin') {
    return { student: '/admin/students.html', teacher: '/admin/teachers.html', class: '/admin/classes.html', subject: '/admin/subjects.html', task: '/admin/tasks.html', leave: '/admin/leave-requests.html' };
  }
  if (role === 'coordinator') {
    return { student: '/coordinator/students.html', teacher: '/coordinator/teachers.html', class: '/coordinator/classes.html', subject: '/coordinator/subjects.html', task: '/coordinator/tasks.html', leave: '/coordinator/leave-requests.html' };
  }
  if (role === 'teacher') {
    return { student: '/teacher/classes.html', teacher: '/teacher/profile.html', class: '/teacher/classes.html', subject: '/teacher/subjects.html', task: '/teacher/my-tasks.html', leave: '/teacher/leave.html' };
  }
  return { student: '/student/profile.html', teacher: '/student/subjects.html', class: '/student/subjects.html', subject: '/student/subjects.html', task: '/student/student-dashboard.html' };
}

router.get('/', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return ok(res, { query: q, results: [] });
  const like = `%${q}%`;
  const role = req.user.role;
  const links = linksFor(role);
  const results = [];
  const push = (type, icon, title, subtitle) => {
    if (title) results.push({ type, icon, title, subtitle: subtitle || '', url: links[type] });
  };

  if (role === 'admin' || role === 'coordinator') {
    const [students, teachers, classes, subjects, tasks, leaves] = await Promise.all([
      db.query(`SELECT name, student_id, roll_no, class FROM students
                 WHERE name ILIKE $1 OR student_id ILIKE $1 OR roll_no ILIKE $1
                 ORDER BY name LIMIT ${LIMIT}`, [like]),
      db.query(`SELECT name, email, department, specialization FROM teachers
                 WHERE name ILIKE $1 OR email ILIKE $1 OR department ILIKE $1 OR specialization ILIKE $1
                 ORDER BY name LIMIT ${LIMIT}`, [like]),
      db.query(`SELECT class_name, grade_level, section FROM classes
                 WHERE class_name ILIKE $1 OR grade_level ILIKE $1
                 ORDER BY class_name LIMIT ${LIMIT}`, [like]),
      db.query(`SELECT subject_name, subject_code, class_name FROM subjects
                 WHERE subject_name ILIKE $1 OR subject_code ILIKE $1
                 ORDER BY subject_name LIMIT ${LIMIT}`, [like]),
      db.query(`SELECT tk.task_name, tk.status, t.name AS teacher_name FROM tasks tk
                 JOIN teachers t ON t.teacher_id = tk.assigned_teacher_id
                 WHERE tk.task_name ILIKE $1 OR tk.description ILIKE $1
                 ORDER BY tk.due_date LIMIT ${LIMIT}`, [like]),
      db.query(`SELECT l.leave_type, l.status, t.name AS teacher_name FROM leave_requests l
                 JOIN teachers t ON t.teacher_id = l.teacher_id
                 WHERE l.leave_type ILIKE $1 OR l.reason ILIKE $1 OR t.name ILIKE $1
                 ORDER BY l.created_at DESC LIMIT ${LIMIT}`, [like]),
    ]);
    students.rows.forEach((r) => push('student', 'fa-user-graduate', r.name, [r.roll_no, r.class].filter(Boolean).join(' · ')));
    teachers.rows.forEach((r) => push('teacher', 'fa-chalkboard-user', r.name, [r.specialization || r.department, r.email].filter(Boolean).join(' · ')));
    classes.rows.forEach((r) => push('class', 'fa-users', r.class_name, [r.grade_level, r.section && `Section ${r.section}`].filter(Boolean).join(' · ')));
    subjects.rows.forEach((r) => push('subject', 'fa-book-open', r.subject_name, [r.subject_code, r.class_name].filter(Boolean).join(' · ')));
    tasks.rows.forEach((r) => push('task', 'fa-list-check', r.task_name, [r.teacher_name, r.status].filter(Boolean).join(' · ')));
    leaves.rows.forEach((r) => push('leave', 'fa-calendar-alt', `${r.leave_type} — ${r.teacher_name}`, r.status));
    return ok(res, { query: q, results });
  }

  if (role === 'teacher') {
    const scope = await teacherScope(req.user);
    if (!scope.teacherId) return ok(res, { query: q, results: [] });
    const classIds = scope.classIds.length ? scope.classIds : [0];
    const [students, me, classes, subjects, tasks, leaves] = await Promise.all([
      db.query(`SELECT name, roll_no, class FROM students
                 WHERE (class_id = ANY($2::int[]) OR class = ANY($3::text[]))
                   AND (name ILIKE $1 OR student_id ILIKE $1 OR roll_no ILIKE $1)
                 ORDER BY name LIMIT ${LIMIT}`,
        [like, classIds, scope.classNames.length ? scope.classNames : ['']]),
      db.query(`SELECT name, email, department, specialization FROM teachers
                 WHERE teacher_id = $2 AND (name ILIKE $1 OR email ILIKE $1
                   OR department ILIKE $1 OR specialization ILIKE $1) LIMIT 1`,
        [like, scope.teacherId]),
      db.query(`SELECT class_name, grade_level, section FROM classes
                 WHERE class_id = ANY($2::int[])
                   AND (class_name ILIKE $1 OR grade_level ILIKE $1)
                 ORDER BY class_name LIMIT ${LIMIT}`, [like, classIds]),
      db.query(`SELECT subject_name, subject_code, class_name FROM subjects
                 WHERE (teacher_id = $2
                        OR subject_id IN (SELECT subject_id FROM lecture_assignments
                                           WHERE teacher_id = $2))
                   AND (subject_name ILIKE $1 OR subject_code ILIKE $1)
                 ORDER BY subject_name LIMIT ${LIMIT}`, [like, scope.teacherId]),
      db.query(`SELECT task_name, status FROM tasks
                 WHERE assigned_teacher_id = $2
                   AND (task_name ILIKE $1 OR description ILIKE $1)
                 ORDER BY due_date LIMIT ${LIMIT}`, [like, scope.teacherId]),
      db.query(`SELECT leave_type, status FROM leave_requests
                 WHERE teacher_id = $2 AND (leave_type ILIKE $1 OR reason ILIKE $1)
                 ORDER BY created_at DESC LIMIT ${LIMIT}`, [like, scope.teacherId]),
    ]);
    students.rows.forEach((r) => push('student', 'fa-user-graduate', r.name, [r.roll_no, r.class].filter(Boolean).join(' · ')));
    me.rows.forEach((r) => push('teacher', 'fa-chalkboard-user', r.name, [r.specialization || r.department, r.email].filter(Boolean).join(' · ')));
    classes.rows.forEach((r) => push('class', 'fa-users', r.class_name, [r.grade_level, r.section && `Section ${r.section}`].filter(Boolean).join(' · ')));
    subjects.rows.forEach((r) => push('subject', 'fa-book-open', r.subject_name, [r.subject_code, r.class_name].filter(Boolean).join(' · ')));
    tasks.rows.forEach((r) => push('task', 'fa-list-check', r.task_name, r.status));
    leaves.rows.forEach((r) => push('leave', 'fa-calendar-alt', r.leave_type, r.status));
    return ok(res, { query: q, results });
  }

  // Student: own record + subjects of their own class only.
  const me = (await db.query(
    'SELECT name, roll_no, class, class_id FROM students WHERE student_id = $1',
    [req.user.ref_id || ''])).rows[0];
  if (me) {
    const hay = `${me.name} ${me.roll_no} ${me.class}`.toLowerCase();
    if (hay.includes(q.toLowerCase())) {
      push('student', 'fa-user-graduate', me.name, [me.roll_no, me.class].filter(Boolean).join(' · '));
    }
    const subjects = await db.query(
      `SELECT subject_name, subject_code, class_name FROM subjects
        WHERE (class_id = $2 OR class_name = $3)
          AND (subject_name ILIKE $1 OR subject_code ILIKE $1)
        ORDER BY subject_name LIMIT ${LIMIT}`,
      [like, me.class_id || 0, me.class || '']);
    subjects.rows.forEach((r) => push('subject', 'fa-book-open', r.subject_name, [r.subject_code, r.class_name].filter(Boolean).join(' · ')));
  }
  return ok(res, { query: q, results });
}));

module.exports = router;
