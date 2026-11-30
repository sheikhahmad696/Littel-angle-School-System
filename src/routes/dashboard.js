const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { ok, asyncHandler } = require('../utils');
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

router.get('/summary', asyncHandler(async (req, res) => ok(res, await summaryData())));

router.get('/stats', asyncHandler(async (req, res) => ok(res, await summaryData())));

router.get('/recent', asyncHandler(async (req, res) => {
  const limit = Math.min(20, parseInt(req.query.limit, 10) || 5);
  const students = await db.query('SELECT student_id AS ref, name, created_at FROM students ORDER BY created_at DESC LIMIT $1', [limit]);
  const fees = await db.query('SELECT voucher_no AS ref, student_name AS name, created_at FROM fees ORDER BY created_at DESC LIMIT $1', [limit]);
  return ok(res, { students: students.rows, fees: fees.rows });
}));

module.exports = router;
