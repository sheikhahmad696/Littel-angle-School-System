// Auth helpers — JWT + bcrypt only. No plain-text password comparison,
// no default password, no hardcoded secret.
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

function jwtSecret() {
  const s = process.env.JWT_SECRET;
  if (!s) {
    throw new Error(
      'JWT_SECRET is not set. Set a long random value in Vercel ' +
      'Project Settings -> Environment Variables (see DEPLOY.md). ' +
      'There is no default secret.'
    );
  }
  return s;
}

async function hashPassword(plain) {
  if (!plain || plain.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  return bcrypt.hash(plain, 10);
}

// bcrypt comparison ONLY. A stored value that is not a bcrypt hash never matches.
async function verifyPassword(plain, hashed) {
  if (!plain || !hashed || !hashed.startsWith('$2')) return false;
  return bcrypt.compare(plain, hashed);
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, name: user.name, ref_id: user.ref_id },
    jwtSecret(),
    { expiresIn: '24h' }
  );
}

function verifyToken(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authenticated. Please sign in.' });
  }
  try {
    req.user = jwt.verify(token, jwtSecret());
    return next();
  } catch (e) {
    return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
  }
}

function checkRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to do that.' });
    }
    return next();
  };
}

// Students may only read their own record; teachers/admins are unrestricted here.
function scopeStudent(req, res, next) {
  if (req.user && req.user.role === 'student') {
    req.studentScope = req.user.ref_id; // e.g. 'ST001'
  }
  return next();
}

// Coordinator = full operational admin (Sofia, 2026-12-24): every admin-only
// operational route accepts admin OR coordinator. The only exceptions are
// coordinator management and user/admin creation, which stay admin-only.
const requireRole = checkRole;
const isAdminOrCoordinator = (req) => !!(req.user && ['admin', 'coordinator'].includes(req.user.role));
const requireAdminOrCoordinator = checkRole('admin', 'coordinator');

module.exports = { hashPassword, verifyPassword, signToken, verifyToken, checkRole, requireRole, isAdminOrCoordinator, requireAdminOrCoordinator, scopeStudent };
