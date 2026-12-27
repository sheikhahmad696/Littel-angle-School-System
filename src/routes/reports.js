// Reports / chart aggregates — one real-data source for every graph in
// the project (admin dashboard, fees, attendance, teacher/student portals).
// No dummy series: empty tables return zero-filled series and empty arrays
// so the UI can show a professional empty state instead of a broken chart.
const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { ok, asyncHandler } = require('../utils');
const { teacherScope } = require('../teacherScope');

const router = express.Router();
router.use(verifyToken);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function num(v) { const n = Number(v || 0); return Number.isFinite(n) ? n : 0; }
function pad(n) { return String(n).padStart(2, '0'); }
// Normalise a DATE/TIMESTAMPTZ value (Date object from pg, string from
// pg-mem) to a local YYYY-MM-DD string.
function isoDay(v) {
  if (!v) return '';
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  return String(v).slice(0, 10);
}
function monthKey(year, monthNum) { return `${year}-${pad(monthNum)}`; }

// Last N calendar months ending with the current month, oldest first.
function lastMonths(n) {
  const out = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({
      key: monthKey(d.getFullYear(), d.getMonth() + 1),
      label: MONTHS[d.getMonth()].slice(0, 3),
      month: MONTHS[d.getMonth()],
      year: d.getFullYear(),
    });
  }
  return out;
}
function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push({
      key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      weekday: d.toLocaleDateString('en-GB', { weekday: 'short' }),
    });
  }
  return out;
}
function feeDisplayStatus(f, today) {
  if (f.status === 'Pending' && f.due_date && isoDay(f.due_date) < today) return 'Overdue';
  return f.status;
}

// scope=null -> whole school (admin/coordinator). A teacher scope limits
// every series to their own classes/subjects; fees/payroll are office
// data and come back empty for a teacher.
async function schoolCharts(scope) {
  const months = lastMonths(6);
  const days = lastDays(7);
  const today = days[days.length - 1].key;
  const since = days[0].key < months[0].key + '-01' ? days[0].key : months[0].key + '-01';

  const [fees, attendance, students, exams, payroll, classes, teachers, subjects, lectures] = await Promise.all([
    db.query('SELECT month, year, amount, total_amount, fine_amount, status, due_date, class_name FROM fees'),
    db.query('SELECT type, ref_id, name, status, date, class_name FROM attendance WHERE date >= $1', [since]),
    db.query('SELECT class, class_id, status, admission_date, created_at FROM students'),
    db.query('SELECT subject_name, class_name, marks_obtained, total_marks, exam_date, status FROM exams'),
    db.query('SELECT month, year, net_salary, payment_status FROM payroll'),
    db.query('SELECT class_id, class_name FROM classes'),
    db.query('SELECT COUNT(*)::int AS total FROM teachers'),
    db.query('SELECT subject_id FROM subjects'),
    db.query('SELECT teacher_id FROM lecture_assignments').catch(() => ({ rows: [] })),
  ]);

  let feeRows = fees.rows;
  let attRows = attendance.rows;
  let studentRows = students.rows;
  let examRows = exams.rows;
  let payrollRows = payroll.rows;
  let classRows = classes.rows;
  let subjectRows = subjects.rows;
  let lectureRows = lectures.rows;
  let teacherTotal = teachers.rows[0] ? teachers.rows[0].total : 0;
  if (scope) {
    const classIds = new Set(scope.classIds);
    const classNames = new Set(scope.classNames);
    const subjectIds = new Set(scope.subjectIds);
    feeRows = [];
    payrollRows = [];
    attRows = attRows.filter((a) => a.type !== 'teacher' && classNames.has(a.class_name));
    studentRows = studentRows.filter((st) => classIds.has(st.class_id) || classNames.has(st.class));
    classRows = classRows.filter((c) => classIds.has(c.class_id));
    subjectRows = subjectRows.filter((sb) => subjectIds.has(sb.subject_id));
    lectureRows = lectureRows.filter((l) => l.teacher_id === scope.teacherId);
    teacherTotal = scope.teacherId ? 1 : 0;
    const ownSubjectNames = new Set(
      (await db.query(`SELECT subject_name FROM subjects
                        WHERE teacher_id = $1
                           OR subject_id IN (SELECT subject_id FROM lecture_assignments
                                              WHERE teacher_id = $1)`,
        [scope.teacherId || 0])).rows.map((r) => r.subject_name));
    examRows = examRows.filter((e) => ownSubjectNames.has(e.subject_name)
      && (!e.class_name || classNames.has(e.class_name)));
  }

  // --- Fees: monthly collection (Paid vouchers, by voucher month) + status
  const feeMonthly = months.map(() => 0);
  const feeStatus = {
    Paid: { count: 0, amount: 0 },
    Pending: { count: 0, amount: 0 },
    Overdue: { count: 0, amount: 0 },
  };
  feeRows.forEach((f) => {
    const st = feeDisplayStatus(f, today);
    if (feeStatus[st]) {
      feeStatus[st].count += 1;
      feeStatus[st].amount += num(f.total_amount || f.amount);
    }
    if (f.status === 'Paid') {
      const mi = MONTHS.indexOf(f.month);
      if (mi >= 0) {
        const idx = months.findIndex((m) => m.key === monthKey(f.year, mi + 1));
        if (idx >= 0) feeMonthly[idx] += num(f.total_amount || f.amount);
      }
    }
  });

  // --- Attendance: last 7 days present counts + monthly % + today split
  const weeklyStudents = days.map(() => 0);
  const weeklyTeachers = days.map(() => 0);
  const monthAtt = months.map(() => ({ present: 0, total: 0 }));
  const todayDist = { present: 0, absent: 0, late: 0, leave: 0 };
  attRows.forEach((a) => {
    const day = isoDay(a.date);
    const di = days.findIndex((d) => d.key === day);
    if (di >= 0 && a.status === 'present') {
      if (a.type === 'teacher') weeklyTeachers[di] += 1; else weeklyStudents[di] += 1;
    }
    if (a.type !== 'teacher') {
      const mi = months.findIndex((m) => m.key === day.slice(0, 7));
      if (mi >= 0) {
        monthAtt[mi].total += 1;
        if (a.status === 'present' || a.status === 'late') monthAtt[mi].present += 1;
      }
    }
    if (day === today && todayDist[a.status] !== undefined) todayDist[a.status] += 1;
  });
  const attendanceMonthlyPct = monthAtt.map((m) => (m.total ? Math.round((100 * m.present) / m.total) : 0));

  // --- Students: cumulative growth + distribution by class
  const growth = months.map((m) => {
    const end = `${m.key}-31`;
    return studentRows.filter((s) => {
      const d = isoDay(s.admission_date || s.created_at);
      return !d || d <= end;
    }).length;
  });
  const byClass = {};
  studentRows.forEach((s) => {
    const k = s.class || '—';
    byClass[k] = (byClass[k] || 0) + 1;
  });
  const studentsByClass = Object.keys(byClass).sort()
    .map((k) => ({ class_name: k, students: byClass[k] }));

  // --- Exams: average % per subject (only rows with real marks)
  const examBySubject = {};
  examRows.forEach((e) => {
    const total = num(e.total_marks);
    if (!e.subject_name || total <= 0 || e.marks_obtained === null || e.marks_obtained === undefined) return;
    const k = e.subject_name;
    examBySubject[k] = examBySubject[k] || { sum: 0, count: 0 };
    examBySubject[k].sum += (100 * num(e.marks_obtained)) / total;
    examBySubject[k].count += 1;
  });
  const examsBySubject = Object.keys(examBySubject).sort().map((k) => ({
    subject_name: k,
    average_percent: Math.round(examBySubject[k].sum / examBySubject[k].count),
    results: examBySubject[k].count,
  }));

  // --- Payroll: monthly net salary paid vs pending (last 6 months)
  const payrollPaid = months.map(() => 0);
  const payrollPending = months.map(() => 0);
  payrollRows.forEach((p) => {
    const mi = MONTHS.indexOf(p.month);
    if (mi < 0) return;
    const idx = months.findIndex((m) => m.key === monthKey(p.year, mi + 1));
    if (idx < 0) return;
    if (p.payment_status === 'Paid') payrollPaid[idx] += num(p.net_salary);
    else payrollPending[idx] += num(p.net_salary);
  });

  // Students below 75% attendance (marked days in the window).
  const perStudent = {};
  attRows.forEach((a) => {
    if (a.type === 'teacher' || !a.ref_id) return;
    perStudent[a.ref_id] = perStudent[a.ref_id] || {
      ref_id: a.ref_id, name: a.name || '', class_name: a.class_name || '',
      present: 0, absent: 0, total: 0,
    };
    const s = perStudent[a.ref_id];
    s.total += 1;
    if (a.status === 'present' || a.status === 'late') s.present += 1;
    if (a.status === 'absent') s.absent += 1;
    if (a.name) s.name = a.name;
    if (a.class_name) s.class_name = a.class_name;
  });
  const lowAttendance = Object.values(perStudent)
    .map((s) => ({ ...s, percent: s.total ? Math.round((100 * s.present) / s.total) : 0 }))
    .filter((s) => s.total > 0 && s.percent < 75)
    .sort((a, b) => a.percent - b.percent);

  const classCount = classRows.length;
  const lectureCount = lectureRows.length;
  return {
    months: months.map((m) => m.label),
    month_keys: months.map((m) => m.key),
    fee_collection_monthly: feeMonthly,
    fee_status: feeStatus,
    attendance_weekly: {
      labels: days.map((d) => d.label),
      weekdays: days.map((d) => d.weekday),
      students_present: weeklyStudents,
      teachers_present: weeklyTeachers,
    },
    attendance_monthly_percent: attendanceMonthlyPct,
    attendance_today: todayDist,
    student_growth: growth,
    students_by_class: studentsByClass,
    exams_by_subject: examsBySubject,
    payroll_monthly: { paid: payrollPaid, pending: payrollPending },
    low_attendance: lowAttendance,
    totals: {
      students: studentRows.length,
      teachers: teacherTotal,
      classes: classCount,
      subjects: subjectRows.length,
      fee_vouchers: feeRows.length,
      fee_collected: feeStatus.Paid.amount,
      fee_pending: feeStatus.Pending.amount + feeStatus.Overdue.amount,
      fee_overdue_count: feeStatus.Overdue.count,
      lectures_assigned: lectureCount,
      lecture_slots_empty: Math.max(0, classCount * 7 - lectureCount),
    },
  };
}

// Student-scoped aggregates: only the signed-in student's own records.
async function studentCharts(refId) {
  const months = lastMonths(6);
  const today = lastDays(1)[0].key;
  const [fees, attendance, exams] = await Promise.all([
    db.query('SELECT month, year, amount, total_amount, status, due_date FROM fees WHERE student_id = $1', [refId]),
    db.query("SELECT status, date FROM attendance WHERE type = 'student' AND ref_id = $1", [refId]),
    db.query('SELECT subject_name, marks_obtained, total_marks FROM exams WHERE student_id = $1', [refId]),
  ]);
  const feeStatus = {
    Paid: { count: 0, amount: 0 },
    Pending: { count: 0, amount: 0 },
    Overdue: { count: 0, amount: 0 },
  };
  fees.rows.forEach((f) => {
    const st = feeDisplayStatus(f, today);
    if (feeStatus[st]) {
      feeStatus[st].count += 1;
      feeStatus[st].amount += num(f.total_amount || f.amount);
    }
  });
  const monthAtt = months.map(() => ({ present: 0, total: 0 }));
  attendance.rows.forEach((a) => {
    const mi = months.findIndex((m) => m.key === isoDay(a.date).slice(0, 7));
    if (mi >= 0) {
      monthAtt[mi].total += 1;
      if (a.status === 'present' || a.status === 'late') monthAtt[mi].present += 1;
    }
  });
  const examBySubject = {};
  exams.rows.forEach((e) => {
    const total = num(e.total_marks);
    if (!e.subject_name || total <= 0 || e.marks_obtained === null || e.marks_obtained === undefined) return;
    examBySubject[e.subject_name] = examBySubject[e.subject_name] || { sum: 0, count: 0 };
    examBySubject[e.subject_name].sum += (100 * num(e.marks_obtained)) / total;
    examBySubject[e.subject_name].count += 1;
  });
  return {
    months: months.map((m) => m.label),
    fee_status: feeStatus,
    attendance_monthly_percent: monthAtt.map((m) => (m.total ? Math.round((100 * m.present) / m.total) : 0)),
    exams_by_subject: Object.keys(examBySubject).sort().map((k) => ({
      subject_name: k,
      average_percent: Math.round(examBySubject[k].sum / examBySubject[k].count),
      results: examBySubject[k].count,
    })),
  };
}

router.get('/charts', asyncHandler(async (req, res) => {
  if (req.user.role === 'student') {
    return ok(res, await studentCharts(req.user.ref_id));
  }
  if (req.user.role === 'teacher') {
    return ok(res, await schoolCharts(await teacherScope(req.user)));
  }
  return ok(res, await schoolCharts(null));
}));

module.exports = router;
