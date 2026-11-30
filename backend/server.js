const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

// Import database instance
const db = require('./config/db');

// Import all route files
const studentRoutes = require('./routes/studentroute');
const teacherRoutes = require('./routes/teacherroute');
const classRoutes = require('./routes/classroute');
const subjectRoutes = require('./routes/subjectroute');
const examRoutes = require('./routes/examroute');
const feeRoutes = require('./routes/feeroute');
const attendanceRoutes = require('./routes/attendanceroute');
const payrollRoutes = require('./routes/payrollroute');
const academicYearRoutes = require('./routes/academicyearroute');
const authRoutes = require('./routes/authroute');
const dashboardRoutes = require('./routes/dashboardroute');
const settingsRoutes = require('./routes/settingsroute');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Portal Redirects & Shortcuts (placed before static to intercept folder requests)
app.get(['/admin', '/admin/'], (req, res) => {
    res.redirect('/admin/admin-dashboard.html');
});

app.get(['/teacher', '/teacher/'], (req, res) => {
    res.redirect('/teacher/teacher-dashboard.html');
});

app.get(['/student', '/student/'], (req, res) => {
    res.redirect('/student/student-dashboard.html');
});

app.get(['/login', '/login/'], (req, res) => {
    res.redirect('/student/login.html');
});

// Serve frontend static files
const frontendPath = path.join(__dirname, '../frontend');
const schoolPath = path.join(__dirname, '../School');

app.use(express.static(frontendPath));
app.use('/school', express.static(schoolPath));

// API Routes
app.use('/api/students', studentRoutes);
app.use('/api/teachers', teacherRoutes);
app.use('/api/classes', classRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/academic-year', academicYearRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingsRoutes);

// Root Landing Page
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'OK',
        message: 'The Little Angel School Management API is active and running',
        port: PORT,
        database: db.isMysql ? 'MySQL Connected' : 'Standalone Data Engine (Active)',
        endpoints: [
            '/api/students',
            '/api/teachers',
            '/api/classes',
            '/api/subjects',
            '/api/exams',
            '/api/fees',
            '/api/attendance',
            '/api/payroll',
            '/api/academic-year',
            '/api/auth',
            '/api/dashboard',
            '/api/settings'
        ]
    });
});

// 404 handler for API routes
app.use('/api/*', (req, res) => {
    res.status(404).json({ success: false, message: `API route not found: ${req.originalUrl}` });
});

// Fallback to frontend index for any other route
app.use((req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Error handler
app.use((err, req, res, next) => {
    console.error('Server Error:', err.stack);
    res.status(500).json({ success: false, message: 'Internal Server Error', error: err.message });
});

const server = app.listen(PORT, () => {
    console.log(`\n================================================================`);
    console.log(`  🏫 THE LITTLE ANGEL SCHOOL SYSTEM - SERVER RUNNING`);
    console.log(`================================================================`);
    console.log(`  🌐 Web App:         http://localhost:${PORT}`);
    console.log(`  📊 Admin Portal:    http://localhost:${PORT}/admin`);
    console.log(`  👨‍🏫 Teacher Portal:  http://localhost:${PORT}/teacher`);
    console.log(`  🎓 Student Portal:  http://localhost:${PORT}/student`);
    console.log(`  🏫 School Website:  http://localhost:${PORT}/school/index.html`);
    console.log(`  🔌 API Base URL:    http://localhost:${PORT}/api`);
    console.log(`  ❤️  Health Check:   http://localhost:${PORT}/api/health`);
    console.log(`================================================================\n`);
});

module.exports = app;
