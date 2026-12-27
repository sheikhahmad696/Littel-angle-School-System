const express = require('express');
const db = require('../db');
const { hashPassword, verifyPassword, signToken, verifyToken, checkRole } = require('../auth');
const { ok, fail, asyncHandler, requireFields } = require('../utils');

const router = express.Router();

function redirectFor(role) {
  if (role === 'admin') return '/admin/admin-dashboard.html';
  if (role === 'coordinator') return '/coordinator/coordinator-dashboard.html';
  if (role === 'teacher') return '/teacher/teacher-dashboard.html';
  return '/student/student-dashboard.html';
}

// POST /api/auth/login — the ONLY login path. No demo fallback anywhere.
router.post('/login', asyncHandler(async (req, res) => {
  const { username, password, role } = req.body || {};
  if (!username || !password) return fail(res, 400, 'Please provide username and password.');
  const { rows } = await db.query(
    'SELECT * FROM users WHERE username = $1 OR email = $1', [String(username).trim()]
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.password))) {
    return fail(res, 401, 'Invalid username or password.');
  }
  if (role && user.role.toLowerCase() !== String(role).toLowerCase()) {
    return fail(res, 403, `Access denied for role ${role}.`);
  }
  const loginAt = new Date();
  await db.query('UPDATE users SET last_login = $2 WHERE id = $1', [user.id, loginAt]);
  const token = signToken(user);
  return res.json({
    success: true, message: 'Login successful', token,
    user: { id: user.id, username: user.username, email: user.email, name: user.name, role: user.role, ref_id: user.ref_id, must_change_password: user.must_change_password, last_login: loginAt },
    redirectUrl: redirectFor(user.role),
  });
}));

// Current user from the database (not just the JWT): email, last_login and,
// for teachers/coordinators, their profile fields (department, subject,
// phone, photo) so the profile page and sidebar show real values.
router.get('/me', verifyToken, asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, username, email, role, name, ref_id, must_change_password, last_login, created_at FROM users WHERE id = $1',
    [req.user.id]);
  const user = rows[0] || req.user;
  if (user.role === 'teacher' || user.role === 'coordinator') {
    const table = user.role === 'teacher' ? 'teachers' : 'coordinators';
    const idCol = user.role === 'teacher' ? 'teacher_id' : 'coordinator_id';
    const m = /^[TC](\d+)$/.exec(String(user.ref_id || ''));
    const profile = m
      ? (await db.query(`SELECT * FROM ${table} WHERE ${idCol} = $1`, [parseInt(m[1], 10)])).rows[0]
      : (await db.query(`SELECT * FROM ${table} WHERE email = $1 LIMIT 1`, [user.email])).rows[0];
    if (profile) {
      user.name = profile.name || user.name;
      user.first_name = profile.first_name || null;
      user.last_name = profile.last_name || null;
      user.phone = profile.phone || null;
      user.department = profile.department || null;
      user.specialization = profile.specialization || null;
      user.subject = profile.specialization || null;
      user.qualification = profile.qualification || null;
      user.photo = profile.photo || null;
      user.teacher_id = profile.teacher_id || null;
      if (!user.email) user.email = profile.email || null;
    }
  }
  return ok(res, user);
}));

router.post('/logout', (req, res) => ok(res, { message: 'Logged out successfully.' }));

// Change own password. Required when must_change_password is true.
router.post('/change-password', verifyToken, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) return fail(res, 400, 'Current and new password are required.');
  if (newPassword.length < 8) return fail(res, 400, 'New password must be at least 8 characters.');
  const { rows } = await db.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0] || !(await verifyPassword(currentPassword, rows[0].password))) {
    return fail(res, 401, 'Current password is incorrect.');
  }
  const hashed = await hashPassword(newPassword);
  await db.query('UPDATE users SET password = $1, must_change_password = FALSE WHERE id = $2', [hashed, req.user.id]);
  return ok(res, { message: 'Password changed successfully.' });
}));

// Admin reset: admin sets a temporary password for a user; that user must
// change it on next login. This is the forgot-password flow — there is no
// mail service, so no reset email is sent and no fake success is shown.
// Admin may reset anyone; a coordinator may reset student/teacher logins
// only — never an admin or coordinator account.
router.post('/reset-password', verifyToken, checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { userId, email, username, temporaryPassword } = req.body || {};
  if (!temporaryPassword || temporaryPassword.length < 8) {
    return fail(res, 400, 'A temporary password of at least 8 characters is required.');
  }
  const key = userId || email || username;
  if (!key) return fail(res, 400, 'Provide userId, email or username.');
  if (req.user.role !== 'admin') {
    const isNum = /^\d+$/.test(String(key));
    const target = isNum
      ? await db.query('SELECT role FROM users WHERE id = $1', [Number(key)])
      : await db.query('SELECT role FROM users WHERE email = $1 OR username = $1', [String(key)]);
    if (!target.rows[0]) return fail(res, 404, 'User not found.');
    if (!['student', 'teacher'].includes(target.rows[0].role)) {
      return fail(res, 403, 'Only an admin can reset an admin or coordinator password.');
    }
  }
  const hashed = await hashPassword(temporaryPassword);
  // Match by id only when the key is numeric; otherwise by email/username.
  // (Comparing an email string to the integer id column errors in Postgres.)
  const isNumeric = /^\d+$/.test(String(key));
  const { rowCount } = isNumeric
    ? await db.query('UPDATE users SET password = $1, must_change_password = TRUE WHERE id = $2', [hashed, Number(key)])
    : await db.query('UPDATE users SET password = $1, must_change_password = TRUE WHERE email = $2 OR username = $2', [hashed, String(key)]);
  // rowCount is 0 when no such user — do not leak which identifier was wrong.
  if (!rowCount) return fail(res, 404, 'User not found.');
  return ok(res, { message: 'Temporary password set. The user must change it on next sign-in.' });
}));

// Public registration is DISABLED by design for a school system.
// Accounts are created only by an admin (see POST /api/auth/users below).
router.post('/register', (req, res) => fail(res, 403, 'Public registration is disabled. Ask an administrator to create your account.'));
router.post('/signup', (req, res) => fail(res, 403, 'Public registration is disabled. Ask an administrator to create your account.'));

// Admin creates a linked user account (student/teacher/coordinator/admin).
// A coordinator may create ONLY a student login (the student-admission flow
// creates it through this endpoint) — never admin/coordinator/teacher here.
router.post('/users', verifyToken, checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const missing = requireFields(req.body || {}, ['username', 'email', 'password', 'role']);
  if (missing) return fail(res, 400, missing);
  const { username, email, password, role, name, ref_id } = req.body;
  if (req.user.role !== 'admin' && role !== 'student') {
    return fail(res, 403, 'Only an admin can create admin, coordinator or teacher accounts.');
  }
  if (!['admin', 'coordinator', 'teacher', 'student'].includes(role)) return fail(res, 400, 'Role must be admin, coordinator, teacher or student.');
  const hashed = await hashPassword(password);
  try {
    const { rows } = await db.query(
      `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6, TRUE) RETURNING id, username, email, role, name, ref_id`,
      [username, email, hashed, role, name || null, ref_id || null]
    );
    return res.status(201).json({ success: true, message: 'Account created. The user must change their password on first sign-in.', data: rows[0] });
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A user with that username or email already exists.');
    throw e;
  }
}));

router.get('/users', verifyToken, checkRole('admin'), asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT id, username, email, role, name, ref_id, must_change_password, last_login, created_at FROM users ORDER BY created_at DESC');
  return ok(res, rows);
}));

module.exports = router;
