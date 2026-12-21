// Express app factory — used by server.js (local) and api/index.js (Vercel).
const express = require('express');
const cors = require('cors');
const path = require('path');
const { verifyToken } = require('./auth');
const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/students');
const teacherRoutes = require('./routes/teachers');
const classRoutes = require('./routes/classes');
const subjectRoutes = require('./routes/subjects');
const examRoutes = require('./routes/exams');
const feeRoutes = require('./routes/fees');
const attendanceRoutes = require('./routes/attendance');
const payrollRoutes = require('./routes/payroll');
const academicRoutes = require('./routes/academic');
const dashboardRoutes = require('./routes/dashboard');
const settingsRoutes = require('./routes/settings');
const eventsRoutes = require('./routes/events');
const db = require('./db');

function createApp() {
  const app = express();
  const allowedOrigin = process.env.ALLOWED_ORIGIN || 'http://localhost:5000';
  app.use(cors({
    origin: (origin, cb) => {
      // Allow same-origin / no-origin requests, and the configured deployed origin.
      if (!origin || origin === allowedOrigin) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  app.get('/api/health', async (req, res) => {
    try {
      await db.checkConnection();
      res.json({ success: true, status: 'OK', message: 'The Little Angel School Management API is active and running', database: 'Postgres Connected', endpoints: ['/api/students', '/api/teachers', '/api/classes', '/api/subjects', '/api/exams', '/api/fees', '/api/attendance', '/api/payroll', '/api/academic-year', '/api/auth', '/api/dashboard', '/api/settings', '/api/events'] });
    } catch (e) {
      res.status(503).json({ success: false, status: 'ERROR', message: 'Database unavailable. Check DATABASE_URL.', database: 'Postgres Unreachable' });
    }
  });

  // Public auth only: login (+ disabled register). Everything else is protected
  // inside its router by verifyToken (see src/routes/*).
  app.use('/api/auth', authRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/teachers', teacherRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/subjects', subjectRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/academic-year', academicRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/events', eventsRoutes);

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
  app.get(['/student', '/student/'], (req, res) => res.redirect('/student/student-dashboard.html'));
  app.get(['/login', '/login/'], (req, res) => res.redirect('/student/login.html'));
  // The site index IS the School Website home page (the portal hub page was
  // removed). public/index.html no longer exists, so serve School/index.html.
  app.get('/', (req, res) => res.sendFile(path.join(schoolPath, 'index.html')));
  app.use((req, res) => res.sendFile(path.join(schoolPath, 'index.html')));

  // Error handler — never leak stack traces to the client.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      return res.status(413).json({ success: false, message: 'Uploaded file payload is too large. Please upload a smaller file.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, message: 'Invalid JSON request body.' });
    }
    console.error('Server Error:', err);
    res.status(500).json({ success: false, message: 'Internal Server Error' });
  });
  return app;
}

module.exports = { createApp };
