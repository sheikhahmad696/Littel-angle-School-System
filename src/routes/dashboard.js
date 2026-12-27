const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { ok, asyncHandler } = require('../utils');
const { teacherScope } = require('../teacherScope');
const router = express.Router();
router.use(verifyToken);

async function summaryData() {
  // Separate simple COUNT queries (portable across Postgres and pg-mem).
  const q = async (sql) => (await db.query(sql)).rows[0].total;
  const students = await q('SELECT COUNT(*)::int AS total FROM students');
  const teachers = await q('SELECT COUNT(*)::int AS total FROM teachers');
  const classes = await q('SELECT COUNT(*)::int AS total FROM classes');
  const subjects = await q('SELECT COUNT(*)::int AS total FROM subjects');
  const feesPending = (await db.query("SELECT COALESCE(SUM(total_amount),0)::float AS total FROM fees WHERE status='Pending'")).rows[0].total;
  const feesCollected = (await db.query("SELECT COALESCE(SUM(amount),0)::float AS total FROM fees WHERE status='Paid'")).rows[0].total;
  const presentToday = await q("SELECT COUNT(*)::int AS total FROM attendance WHERE date = CURRENT_DATE AND status='present'");
  return { students, teachers, classes, subjects, fees_pending: feesPending, fees_collected: feesCollected, present_today: presentToday };
}

// Teacher scope: only their own classes, subjects and the students in
// those classes. Fees are office data — never shown to a teacher.
async function teacherSummary(user) {
  const scope = await teacherScope(user);
  const classIds = scope.classIds.length ? scope.classIds : [0];
  const classNames = scope.classNames.length ? scope.classNames : [''];
  const students = (await db.query(
    `SELECT COUNT(*)::int AS total FROM students
      WHERE class_id = ANY($1::int[]) OR class = ANY($2::text[])`,
    [classIds, classNames])).rows[0].total;
  const presentToday = (await db.query(
    `SELECT COUNT(*)::int AS total FROM attendance
      WHERE date = CURRENT_DATE AND status = 'present' AND type = 'student'
        AND class_name = ANY($1::text[])`,
    [classNames])).rows[0].total;
  return {
    students,
    teachers: scope.teacherId ? 1 : 0,
    classes: scope.classIds.length,
    subjects: scope.subjectIds.length,
    fees_pending: 0,
    fees_collected: 0,
    present_today: presentToday,
  };
}

router.get('/summary', asyncHandler(async (req, res) => ok(res,
  req.user.role === 'teacher' ? await teacherSummary(req.user) : await summaryData())));

router.get('/stats', asyncHandler(async (req, res) => ok(res,
  req.user.role === 'teacher' ? await teacherSummary(req.user) : await summaryData())));

router.get('/recent', asyncHandler(async (req, res) => {
  const limit = Math.min(20, parseInt(req.query.limit, 10) || 5);
  if (req.user.role === 'teacher') {
    const scope = await teacherScope(req.user);
    const classIds = scope.classIds.length ? scope.classIds : [0];
    const classNames = scope.classNames.length ? scope.classNames : [''];
    const students = await db.query(
      `SELECT student_id AS ref, name, created_at FROM students
        WHERE class_id = ANY($2::int[]) OR class = ANY($3::text[])
        ORDER BY created_at DESC LIMIT $1`,
      [limit, classIds, classNames]);
    return ok(res, { students: students.rows, fees: [] });
  }
  const students = await db.query('SELECT student_id AS ref, name, created_at FROM students ORDER BY created_at DESC LIMIT $1', [limit]);
  const fees = await db.query('SELECT voucher_no AS ref, student_name AS name, created_at FROM fees ORDER BY created_at DESC LIMIT $1', [limit]);
  return ok(res, { students: students.rows, fees: fees.rows });
}));

module.exports = router;
