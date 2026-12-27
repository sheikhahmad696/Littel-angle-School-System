// In-app notifications (Sofia, 2026-12-27): one row per recipient user,
// shown in the header bell on every portal. Generation is best-effort —
// a notification failure must never fail the action that triggered it —
// and dedupe_key stops the same event notifying a user twice.
const db = require('./db');

const DASHBOARD_BY_ROLE = {
  admin: '/admin/admin-dashboard.html',
  coordinator: '/coordinator/coordinator-dashboard.html',
  teacher: '/teacher/teacher-dashboard.html',
  student: '/student/student-dashboard.html',
};

function urlForRole(url, role) {
  if (!url) return DASHBOARD_BY_ROLE[role] || '/';
  if (typeof url === 'string') return url;
  return url[role] || url.default || DASHBOARD_BY_ROLE[role] || '/';
}

// Insert for explicit user ids. `url` may be a string or {role: url} map
// so each recipient lands on their own portal's page.
async function notifyUsers(userIds, { type, title, message, url, icon, entityType, entityId, dedupeKey, excludeUserId } = {}) {
  try {
    const ids = [...new Set((userIds || []).map((n) => parseInt(n, 10)).filter((n) => n > 0))]
      .filter((n) => n !== parseInt(excludeUserId, 10));
    if (!ids.length || !title) return 0;
    const { rows } = await db.query(
      `SELECT id, role FROM users WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(',')})`, ids);
    let inserted = 0;
    for (const u of rows) {
      const r = await db.query(
        `INSERT INTO notifications (user_id, type, title, message, url, icon, entity_type, entity_id, dedupe_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING
         RETURNING notification_id`,
        [u.id, type || 'info', String(title).slice(0, 200),
         message ? String(message).slice(0, 500) : null,
         urlForRole(url, u.role), icon || 'fa-bell',
         entityType || null, entityId != null ? String(entityId) : null,
         dedupeKey || null]);
      if (r.rows[0]) inserted++;
    }
    return inserted;
  } catch (e) {
    console.error('Notification failed:', e.message);
    return 0;
  }
}

async function userIdsForRoles(roles) {
  const { rows } = await db.query(
    `SELECT id FROM users WHERE role IN (${roles.map((_, i) => `$${i + 1}`).join(',')})`, roles);
  return rows.map((r) => r.id);
}

async function notifyRoles(roles, payload) {
  try { return await notifyUsers(await userIdsForRoles(roles), payload); }
  catch (e) { console.error('Notification failed:', e.message); return 0; }
}

async function notifyAll(payload) {
  return notifyRoles(['admin', 'coordinator', 'teacher', 'student'], payload);
}

// The login behind a teacher record: ref_id 'T<id>', falling back to the
// teacher's email (same rule as attendanceAssignment.resolveTeacherId).
async function userIdForTeacher(teacherId) {
  const { rows } = await db.query(
    `SELECT u.id FROM users u
      WHERE u.role = 'teacher'
        AND (u.ref_id = $1 OR u.email = (SELECT email FROM teachers WHERE teacher_id = $2))
      ORDER BY CASE WHEN u.ref_id = $1 THEN 0 ELSE 1 END LIMIT 1`,
    [`T${teacherId}`, teacherId]);
  return rows[0] ? rows[0].id : null;
}

async function notifyTeacher(teacherId, payload) {
  try {
    const id = await userIdForTeacher(teacherId);
    return id ? await notifyUsers([id], payload) : 0;
  } catch (e) { console.error('Notification failed:', e.message); return 0; }
}

async function notifyStudent(studentId, payload) {
  try {
    const { rows } = await db.query(
      `SELECT id FROM users WHERE role = 'student' AND ref_id = $1 LIMIT 1`, [String(studentId)]);
    return rows[0] ? await notifyUsers([rows[0].id], payload) : 0;
  } catch (e) { console.error('Notification failed:', e.message); return 0; }
}

module.exports = { notifyUsers, notifyRoles, notifyAll, notifyTeacher, notifyStudent, userIdsForRoles, userIdForTeacher, DASHBOARD_BY_ROLE };
