// Express app factory — used by server.js (local) and api/index.js (Vercel).
const express = require('express');
const cors = require('cors');
const path = require('path');
const { verifyToken } = require('./auth');
const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/students');
const teacherRoutes = require('./routes/teachers');
const coordinatorRoutes = require('./routes/coordinators');
const classRoutes = require('./routes/classes');
const subjectRoutes = require('./routes/subjects');
const lectureAssignmentRoutes = require('./routes/lecture-assignments');
const examRoutes = require('./routes/exams');
const feeRoutes = require('./routes/fees');
const attendanceRoutes = require('./routes/attendance');
const payrollRoutes = require('./routes/payroll');
const academicRoutes = require('./routes/academic');
const dashboardRoutes = require('./routes/dashboard');
const reportRoutes = require('./routes/reports');
const eventsRoutes = require('./routes/events');
const taskRoutes = require('./routes/tasks');
const attendanceAssignmentRoutes = require('./routes/attendance-assignments');
const searchRoutes = require('./routes/search');
const leaveRoutes = require('./routes/leaves');
const notificationRoutes = require('./routes/notifications');
const db = require('./db');
const { ensureSchema } = require('./migrate');

function createApp() {
  const app = express();
  const allowedOrigin = process.env.ALLOWED_ORIGIN || 'http://localhost:5000';
  app.use(cors({
    origin: (origin, cb) => {
      // Allow same-origin / no-origin requests, and the configured deployed origin.
      if (!origin || origin === allowedOrigin) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  // Student photos arrive as data URLs (~500 KB max, validated in the
  // students route) — the default 100 KB JSON limit would reject them.
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', async (req, res) => {
    try {
      await db.checkConnection();
      res.json({ success: true, status: 'OK', message: 'The Little Angel School Management API is active and running', database: 'Postgres Connected', endpoints: ['/api/students', '/api/teachers', '/api/coordinators', '/api/classes', '/api/subjects', '/api/lecture-assignments', '/api/exams', '/api/fees', '/api/attendance', '/api/payroll', '/api/academic-year', '/api/auth', '/api/dashboard', '/api/reports', '/api/events', '/api/tasks', '/api/attendance-assignments', '/api/search', '/api/leaves', '/api/notifications'] });
    } catch (e) {
      res.status(503).json({ success: false, status: 'ERROR', message: 'Database unavailable. Check DATABASE_URL.', database: 'Postgres Unreachable' });
    }
  });

  // Additive column migration (photo/session/LA-roll index), once per
  // process, before any API route touches the students table.
  app.use('/api', async (req, res, next) => {
    try { await ensureSchema(); } catch (e) { /* logged in migrate.js */ }
    next();
  });

  // Public auth only: login (+ disabled register). Everything else is protected
  // inside its router by verifyToken (see src/routes/*).
  app.use('/api/auth', authRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/teachers', teacherRoutes);
  app.use('/api/coordinators', coordinatorRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/subjects', subjectRoutes);
  app.use('/api/lecture-assignments', lectureAssignmentRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/academic-year', academicRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/events', eventsRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/attendance-assignments', attendanceAssignmentRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/leaves', leaveRoutes);
  app.use('/api/notifications', notificationRoutes);

  app.use('/api/*', (req, res) => res.status(404).json({ success: false, message: `API route not found: ${req.originalUrl}` }));

  // Static frontend (local dev). On Vercel, public/ is served by @vercel/static
  // and this fallback is only used for non-API routes.
  const publicPath = path.join(__dirname, '..', 'public');
  const schoolPath = path.join(__dirname, '..', 'School');
  app.use(express.static(publicPath));
  // School Website files at /school/* (same as on Vercel).
  app.use('/school', express.static(schoolPath));
  app.get(['/admin', '/admin/'], (req, res) => res.redirect('/admin/admin-dashboard.html'));
  app.get(['/teacher', '/teacher/'], (req, res) => res.redirect('/teacher/teacher-dashboard.html'));
  app.get(['/coordinator', '/coordinator/'], (req, res) => res.redirect('/coordinator/coordinator-dashboard.html'));
  app.get(['/student', '/student/'], (req, res) => res.redirect('/student/student-dashboard.html'));
  app.get(['/login', '/login/'], (req, res) => res.redirect('/student/login.html'));
  // The site index IS the School Website home page (the portal hub page was
  // removed). public/index.html no longer exists, so serve School/index.html.
  app.get('/', (req, res) => res.sendFile(path.join(schoolPath, 'index.html')));
  app.use((req, res) => res.sendFile(path.join(schoolPath, 'index.html')));

  // Error handler — never leak stack traces to the client.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, message: 'That upload is too large. Please use a smaller photo.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, message: 'The request could not be read. Please try again.' });
    }
    console.error('Server Error:', err);
    res.status(500).json({ success: false, message: 'Internal Server Error' });
  });
  return app;
}

module.exports = { createApp };
