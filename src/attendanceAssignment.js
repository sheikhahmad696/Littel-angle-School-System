// Daily attendance assignment (Sofia, 2026-12-24): the coordinator (or
// admin) assigns ONE teacher per day to mark attendance. Only that teacher
// may mark/scan/edit student attendance for that date; admin and
// coordinator are always unrestricted. Dates are Asia/Karachi calendar days.
const db = require('./db');
const { fail } = require('./utils');

function todayKarachi() {
  // en-CA gives YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

// Normalise a DATE coming back from pg / pg-mem (string or Date) or a
// client-supplied value to 'YYYY-MM-DD', or null when it is not a real date.
function normalizeDate(value) {
  if (!value) return null;
  let s;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    s = value.toISOString().slice(0, 10);
  } else {
    s = String(value).trim().slice(0, 10);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s;
}

// The teacher record behind a teacher login: ref_id 'T<id>' (set at
// creation), falling back to the login email/username for older accounts.
async function resolveTeacherId(user) {
  if (!user) return null;
  const m = /^T(\d+)$/.exec(String(user.ref_id || ''));
  if (m) return parseInt(m[1], 10);
  const ident = user.username || user.email;
  if (!ident) return null;
  const { rows } = await db.query(
    'SELECT teacher_id FROM teachers WHERE email = $1 LIMIT 1', [ident]
  );
  return rows[0] ? rows[0].teacher_id : null;
}

async function assignmentForDate(date) {
  const { rows } = await db.query(
    `SELECT a.assignment_id, a.assignment_date, a.teacher_id, a.assigned_by,
            a.assigned_by_role, a.assigned_by_name, a.created_at, a.updated_at,
            t.name AS teacher_name, t.email AS teacher_email,
            t.specialization AS teacher_specialization, t.photo AS teacher_photo,
            t.status AS teacher_status
       FROM attendance_assignments a
       JOIN teachers t ON t.teacher_id = a.teacher_id
      WHERE a.assignment_date = $1`,
    [date]
  );
  if (!rows[0]) return null;
  return { ...rows[0], assignment_date: normalizeDate(rows[0].assignment_date) };
}

// Returns true when the request may mark attendance for `date`;
// otherwise sends the 403 and returns false.
async function assertCanMarkAttendance(req, res, date) {
  if (req.user && ['admin', 'coordinator'].includes(req.user.role)) return true;
  const day = normalizeDate(date) || todayKarachi();
  if (req.user && req.user.role === 'teacher') {
    const teacherId = await resolveTeacherId(req.user);
    if (teacherId) {
      const { rows } = await db.query(
        'SELECT assignment_id FROM attendance_assignments WHERE assignment_date = $1 AND teacher_id = $2',
        [day, teacherId]
      );
      if (rows[0]) return true;
    }
  }
  const message = day === todayKarachi()
    ? 'You are not assigned to mark attendance today. Only the teacher assigned by the coordinator can mark attendance today.'
    : `You are not assigned to mark attendance for ${day}. Only the teacher assigned by the coordinator can mark attendance for that date.`;
  fail(res, 403, message);
  return false;
}

module.exports = { todayKarachi, normalizeDate, resolveTeacherId, assignmentForDate, assertCanMarkAttendance };
