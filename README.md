# 🏫 The Little Angel School System - Enterprise Web Application

A full-stack, enterprise-grade School Management System featuring dedicated multi-role portals (**Admin**, **Teacher**, **Student**), a public kindergarten/school marketing website, and a unified RESTful API with automated Dual-Mode Database support (**Live MySQL** + **High-Performance Standalone Engine**).

---

## 🚀 Quick Start Guide

### 1. Prerequisites
- **Node.js** (v18+ or v20+ recommended) & **npm**

### 2. Start the Application
From the project root directory, run:
```bash
npm start
```
The server will boot on port `5000` and display:
```
================================================================
  🏫 THE LITTLE ANGEL SCHOOL SYSTEM - SERVER RUNNING
================================================================
  🌐 Web App Hub:     http://localhost:5000
  📊 Admin Portal:    http://localhost:5000/admin
  👨‍🏫 Teacher Portal:  http://localhost:5000/teacher
  🎓 Student Portal:  http://localhost:5000/student
  🏫 School Website:  http://localhost:5000/school/index.html
  🔌 API Base URL:    http://localhost:5000/api
  ❤️  Health Check:   http://localhost:5000/api/health
================================================================
```

### 3. Open in Your Browser
- Navigate to: **`http://localhost:5000`** to access the **Portal Hub**.
- Or jump directly to any portal via the shortcuts above.

---

## 🔑 Demo Credentials

| Role | Username / ID | Password | Portal URL |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `admin` | `password123` | [`/admin`](http://localhost:5000/admin) |
| **Faculty / Teacher** | `ahmed.khan` | `password123` | [`/teacher`](http://localhost:5000/teacher) |
| **Student** | `ali.khan` | `password123` | [`/student`](http://localhost:5000/student) |

---

## 🛠️ Architecture & Key Features

### 1. 🔄 Intelligent Dual-Mode Database Layer (`backend/config/db.js`)
- **MySQL Mode**: Automatically detects when a MySQL server (e.g. XAMPP, Laragon, or standalone MySQL) is running on port 3306. Executes schema and table migrations automatically.
- **Standalone Engine (Zero-Config Mode)**: If MySQL is offline, the backend automatically activates a high-performance in-memory and JSON-persisted data engine loaded with realistic school data.
- **Zero 500 Crashes**: All endpoints, CRUD operations, filters, searches, and pagination work seamlessly whether MySQL is running or not.
- **Async/Await & Callback Dual Support**: Resolves legacy mysql2 promise/callback mismatches.

### 2. 🌐 Multi-Portal System
- **Admin Portal (`frontend/admin/`)**:
  - Dashboard analytics & charts (ApexCharts & Chart.js).
  - Student Management (admission, fee tracking, attendance, class assignments).
  - Teacher Management (hiring, subject assignments, salary, attendance).
  - Class & Subject Management.
  - Exam Management & Result Analytics.
  - Fee Voucher Generation & Payment Tracking.
  - Staff Payroll & Salary Disbursements.
  - Academic Year Session Tracking.
  - School Timings & Attendance Configuration.
- **Teacher Portal (`frontend/teacher/`)**:
  - Class timetables & assigned subjects.
  - Student attendance marking.
  - Examination marks entry & syllabus tracker.
  - Salary slips & leave applications.
- **Student Portal (`frontend/student/`)**:
  - Course enrollment & schedule.
  - Examination timetable & results.
  - Monthly fee voucher payment status.
  - Attendance history and personal profile.
- **Public School Website (`School/`)**:
  - Responsive multi-page marketing website with admissions, about us, class offerings, team faculty, gallery, and contact forms.

---

## 🔌 API Endpoints Reference

All API routes are prefixed with `/api`:

| Resource | Method | Endpoint | Description |
| :--- | :--- | :--- | :--- |
| **Health** | `GET` | `/api/health` | System & database engine status check |
| **Dashboard** | `GET` | `/api/dashboard/summary` | Summary counters and key metrics |
| **Students** | `GET` | `/api/students` | Get students (supports `?page=`, `?limit=`, `?class=`, `?search=`) |
| | `GET` | `/api/students/stats` | Student demographic statistics |
| | `GET` | `/api/students/:id` | Get student details by ID or `student_id` |
| | `POST` | `/api/students` | Register a new student |
| | `PUT` | `/api/students/:id` | Update student details |
| | `PUT` | `/api/students/:id/toggle-status` | Toggle active/inactive status |
| | `DELETE`| `/api/students/:id` | Delete student record |
| **Teachers** | `GET` | `/api/teachers` | Get all faculty teachers |
| | `GET` | `/api/teachers/stats` | Faculty statistics |
| | `GET` | `/api/teachers/:id` | Get teacher by ID |
| | `POST` | `/api/teachers` | Add a new teacher |
| | `PUT` | `/api/teachers/:id` | Update teacher details |
| | `DELETE`| `/api/teachers/:id` | Delete teacher |
| **Classes** | `GET` | `/api/classes` | Get all classes |
| | `POST` | `/api/classes` | Add a new class |
| | `PUT` | `/api/classes/:id` | Update class |
| | `DELETE`| `/api/classes/:id` | Delete class |
| **Subjects** | `GET` | `/api/subjects` | Get all subjects |
| | `POST` | `/api/subjects` | Add a new subject |
| | `PUT` | `/api/subjects/:id` | Update subject |
| | `DELETE`| `/api/subjects/:id` | Delete subject |
| **Exams** | `GET` | `/api/exams` | Get all examination schedules & results |
| | `POST` | `/api/exams` | Add exam result or schedule |
| | `PUT` | `/api/exams/:id` | Update exam |
| | `DELETE`| `/api/exams/:id` | Delete exam |
| **Fees** | `GET` | `/api/fees` | Get all fee vouchers |
| | `GET` | `/api/fees/stats` | Fee collection metrics |
| | `POST` | `/api/fees` | Generate fee voucher |
| | `PUT` | `/api/fees/:id` | Record payment / update status |
| | `DELETE`| `/api/fees/:id` | Delete fee voucher |
| **Attendance** | `GET` | `/api/attendance/students` | Get student attendance |
| | `POST` | `/api/attendance/students` | Mark student attendance |
| | `GET` | `/api/attendance/teachers` | Get teacher attendance |
| | `POST` | `/api/attendance/teachers` | Mark teacher attendance |
| | `GET` | `/api/attendance/stats` | Overall attendance percentages |
| **Payroll** | `GET` | `/api/payroll` | Get staff payroll disbursements |
| | `GET` | `/api/payroll/stats` | Monthly payroll totals |
| | `POST` | `/api/payroll` | Generate payroll entry |
| **Academic Year** | `GET` | `/api/academic-year` | Get all academic sessions |
| | `GET` | `/api/academic-year/current`| Get active academic year |
| | `POST` | `/api/academic-year` | Create academic year |
| **Auth** | `POST` | `/api/auth/login` | Authenticate with JWT token |
| | `POST` | `/api/auth/register` | Register student or user |
| | `GET` | `/api/auth/me` | Current authenticated user profile |
| **Settings** | `GET` | `/api/settings` | School settings & timings |
| | `PUT` | `/api/settings` | Update school configuration |

---

## 📋 Summary of Fixes Applied

1. **Node Modules & Runtime**:
   - Installed and verified Node.js and complete npm dependencies.
   - Fixed package scripts and added root runner commands.
2. **Port Mismatch & Route URL Fixes**:
   - Resolved conflicting hardcoded ports in frontend JS (`localhost:3000` in `api.js` and `localhost:3001` in `dashboard.js`).
   - Implemented dynamic API URL resolution (`window.location.origin + '/api'`) with fallback to port 5000.
3. **Dual-Mode Database Engine**:
   - Replaced fragile MySQL connection that crashed when MySQL was offline with a resilient Dual-Mode Engine.
   - Unified promise and callback APIs across all models and controllers.
   - Corrected mismatched SQL table names (`Class` -> `classes`, `Subject` -> `subjects`, `FeeVoucher` -> `fees`, etc.) and primary keys (`class_id`, `subject_id`, etc.).
4. **Missing Endpoints Implemented**:
   - Implemented Authentication routes (`/api/auth/login`, `/register`, `/me`).
   - Implemented Dashboard summary route (`/api/dashboard/summary`).
   - Implemented Academic Year routes (`/api/academic-year`).
   - Implemented Settings routes (`/api/settings`).
5. **Static File Serving & Routing**:
   - Configured Express to serve `frontend/`, `School/`, and all portals.
   - Created a modern **Portal Hub** at `http://localhost:5000/`.
   - Added clean routing shortcuts (`/admin`, `/teacher`, `/student`, `/school`).
6. **Repaired 700+ Broken Frontend Links & Populated 0-Byte Files**:
   - Built complete functional pages for previously 0-byte files:
     - `frontend/admin/academicyear/current-year.html`
     - `frontend/admin/academicyear/year-details.html`
     - `frontend/admin/academicyear/year-list.html`
     - `frontend/admin/payroll/payroll-management.html`
     - `frontend/assets/js/dashboard-init.min.min.js`
   - Created missing administrative pages (`subjects/edit.html`, `subjects/assign-teacher.html`, `classes/assign-academic-year.html`, attendance reports, etc.).
   - Normalized relative sidebar links across all subdirectories.
   - Corrected role redirect logic in `login.html` and `logout.html`.
