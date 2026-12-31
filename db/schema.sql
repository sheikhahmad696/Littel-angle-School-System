-- The Little Angel School System — PostgreSQL schema (Neon / Vercel Postgres)
-- Run with:  npm run setup-db        (needs DATABASE_URL)
-- Or in psql: psql "$DATABASE_URL" -f db/schema.sql
--
-- INTENTIONALLY EMPTY: this schema creates tables only. It seeds NO students,
-- NO teachers, NO fees, NO attendance and NO demo users. The UI shows a proper
-- empty state until real records are added through the app.
-- The only account ever created is the admin created by scripts/seed-admin.js
-- from ADMIN_EMAIL / ADMIN_PASSWORD environment variables.

CREATE TABLE IF NOT EXISTS academic_year (
  academic_year_id SERIAL PRIMARY KEY,
  year_name VARCHAR(50) NOT NULL UNIQUE,
  start_date DATE,
  end_date DATE,
  is_current BOOLEAN DEFAULT FALSE,
  status VARCHAR(20) DEFAULT 'Active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS teachers (
  teacher_id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  phone VARCHAR(20) NOT NULL,
  qualification VARCHAR(100),
  specialization VARCHAR(100),
  joining_date DATE,
  salary NUMERIC(10,2) DEFAULT 50000.00,
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','inactive','on-leave')),
  department VARCHAR(50) DEFAULT 'General',
  address TEXT,
  gender VARCHAR(10) DEFAULT 'Male' CHECK (gender IN ('Male','Female','Other')),
  -- Section-wise teacher form (Personal / Education / Emergency / Admin)
  first_name VARCHAR(100),
  last_name VARCHAR(100),
  guardian_name VARCHAR(100),
  cnic VARCHAR(30),
  photo TEXT,
  documents TEXT,
  emergency_contact VARCHAR(50),
  emergency_contact_name VARCHAR(100),
  emergency_contact_address TEXT,
  role VARCHAR(20) DEFAULT 'teacher' CHECK (role IN ('admin','coordinator','teacher')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS classes (
  class_id SERIAL PRIMARY KEY,
  class_name VARCHAR(20) NOT NULL UNIQUE,
  grade_level VARCHAR(50),
  section VARCHAR(10) DEFAULT 'A',
  capacity INT DEFAULT 30,
  max_students INT DEFAULT 30,
  class_teacher VARCHAR(100),
  class_teacher_id INT REFERENCES teachers(teacher_id) ON DELETE SET NULL,
  -- Section-wise class form (Class Information / Class Incharge)
  academic_year VARCHAR(50),
  room_number VARCHAR(50),
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','inactive')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE SEQUENCE IF NOT EXISTS student_seq START 1;
CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  student_id VARCHAR(20) UNIQUE NOT NULL
    DEFAULT ('ST' || LPAD(nextval('student_seq')::text, 3, '0')),
  name VARCHAR(100) NOT NULL,
  class VARCHAR(20) NOT NULL,
  class_id INT REFERENCES classes(class_id) ON DELETE SET NULL,
  roll_no VARCHAR(20) NOT NULL,
  parent_name VARCHAR(100) NOT NULL,
  contact VARCHAR(20) NOT NULL,
  email VARCHAR(100),
  address TEXT,
  gender VARCHAR(10) DEFAULT 'Male' CHECK (gender IN ('Male','Female','Other')),
  dob DATE,
  blood_group VARCHAR(5),
  admission_date DATE,
  previous_school VARCHAR(200),
  father_occupation VARCHAR(100),
  mother_name VARCHAR(100),
  emergency_contact VARCHAR(20),
  photo TEXT,               -- JPEG data URL (resized client-side), shown on the ID card
  session VARCHAR(20),      -- academic session, e.g. '2026-2027'
  first_name VARCHAR(100),  -- name split for the section-wise student form;
  last_name VARCHAR(100),   -- students.name stays "First Last" for list/card/challan
  b_form_number VARCHAR(50),
  documents TEXT,           -- JSON array of {name,type,data_url} (images/PDF, max 5)
  emergency_contact_name VARCHAR(100),
  emergency_contact_address TEXT,
  pickup_person_name VARCHAR(100),
  pickup_person_contact VARCHAR(50),
  notes TEXT,
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (class, roll_no)
);

CREATE TABLE IF NOT EXISTS subjects (
  subject_id SERIAL PRIMARY KEY,
  subject_name VARCHAR(100) NOT NULL,
  subject_code VARCHAR(20) UNIQUE NOT NULL,
  class_id INT REFERENCES classes(class_id) ON DELETE SET NULL,
  class_name VARCHAR(20),
  teacher_id INT REFERENCES teachers(teacher_id) ON DELETE SET NULL,
  teacher_name VARCHAR(100),
  credit_hours INT DEFAULT 0,
  type VARCHAR(20) DEFAULT 'Core',
  -- Section-wise subject form (Subject Information / Assignment);
  -- credit_hours kept for old rows only, no longer shown in the UI.
  description TEXT,
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','inactive')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Assign Classes to Teachers — lecture system. 8 lectures per class;
-- Lecture 1 always belongs to the Class Incharge, so rows here are
-- Lectures 2-8 only. FK CASCADE: deleting a class/subject/teacher
-- removes its lecture assignments instead of orphaning them.
CREATE TABLE IF NOT EXISTS lecture_assignments (
  lecture_assignment_id SERIAL PRIMARY KEY,
  class_id INT NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
  lecture_no INT NOT NULL CHECK (lecture_no >= 2 AND lecture_no <= 8),
  subject_id INT NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
  teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (class_id, lecture_no),
  UNIQUE (teacher_id, lecture_no)
);

CREATE TABLE IF NOT EXISTS exams (
  exam_id SERIAL PRIMARY KEY,
  exam_name VARCHAR(100) NOT NULL,
  class_id INT REFERENCES classes(class_id) ON DELETE SET NULL,
  class_name VARCHAR(20),
  subject_id INT REFERENCES subjects(subject_id) ON DELETE SET NULL,
  subject_name VARCHAR(100),
  student_id VARCHAR(20) REFERENCES students(student_id) ON DELETE CASCADE,
  student_name VARCHAR(100),
  marks_obtained NUMERIC(5,2),
  total_marks NUMERIC(5,2) DEFAULT 100.00,
  grade VARCHAR(5),
  exam_date DATE,
  status VARCHAR(20) DEFAULT 'Scheduled',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fee_structure (
  fee_structure_id SERIAL PRIMARY KEY,
  class_name VARCHAR(20) NOT NULL,
  month VARCHAR(20) NOT NULL,
  year INT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  due_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (class_name, month, year)
);

CREATE TABLE IF NOT EXISTS fees (
  fee_id SERIAL PRIMARY KEY,
  voucher_no VARCHAR(30) UNIQUE NOT NULL
    DEFAULT ('VCH-' || LPAD(nextval('student_seq')::text, 6, '0')),
  challan_no VARCHAR(30) UNIQUE,
  student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  student_name VARCHAR(100),
  class_name VARCHAR(20),
  month VARCHAR(20) NOT NULL,
  year INT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  fine_amount NUMERIC(10,2) DEFAULT 0.00,
  total_amount NUMERIC(10,2),
  due_date DATE,
  payment_date DATE,
  payment_method VARCHAR(20) DEFAULT 'Cash'
    CHECK (payment_method IN ('Cash','Online','Cheque','Bank Transfer')),
  status VARCHAR(20) DEFAULT 'Pending'
    CHECK (status IN ('Paid','Pending','Overdue')),
  transaction_id VARCHAR(100),
  tuition_fee NUMERIC(10,2) DEFAULT 0.00,
  computer_lab_fee NUMERIC(10,2) DEFAULT 0.00,
  science_lab_fee NUMERIC(10,2) DEFAULT 0.00,
  transport_fee NUMERIC(10,2) DEFAULT 0.00,
  transport_route VARCHAR(50),
  exam_fee NUMERIC(10,2) DEFAULT 0.00,
  arrears NUMERIC(10,2) DEFAULT 0.00,
  late_fee NUMERIC(10,2) DEFAULT 300.00,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (student_id, month, year)
);

-- Per-student monthly fee setup: the fee heads entered when a student is
-- created (or edited). Monthly challans are generated from this setup.
CREATE TABLE IF NOT EXISTS student_fee_setup (
  student_id VARCHAR(20) PRIMARY KEY REFERENCES students(student_id) ON DELETE CASCADE,
  tuition_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  computer_lab_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  science_lab_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  transport_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  transport_route VARCHAR(50),
  exam_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  payment_id SERIAL PRIMARY KEY,
  fee_id INT NOT NULL REFERENCES fees(fee_id) ON DELETE CASCADE,
  student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(20) NOT NULL DEFAULT 'Cash',
  transaction_ref VARCHAR(100),
  receipt_no VARCHAR(30) UNIQUE NOT NULL
    DEFAULT ('RCP-' || LPAD(nextval('student_seq')::text, 6, '0')),
  paid_at TIMESTAMPTZ DEFAULT NOW(),
  recorded_by INT -- users.id (no FK here: users table is created below)
);

CREATE TABLE IF NOT EXISTS attendance (
  attendance_id SERIAL PRIMARY KEY,
  type VARCHAR(10) DEFAULT 'student' CHECK (type IN ('student','teacher')),
  ref_id VARCHAR(20) NOT NULL,
  name VARCHAR(100),
  class_name VARCHAR(20),
  date DATE NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('present','absent','late','leave')),
  remarks VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (type, ref_id, date)
);

CREATE TABLE IF NOT EXISTS payroll (
  payroll_id SERIAL PRIMARY KEY,
  teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  teacher_name VARCHAR(100),
  month VARCHAR(20) NOT NULL,
  year INT NOT NULL,
  basic_salary NUMERIC(10,2) NOT NULL,
  allowances NUMERIC(10,2) DEFAULT 0.00,
  deductions NUMERIC(10,2) DEFAULT 0.00,
  net_salary NUMERIC(10,2) NOT NULL,
  payment_status VARCHAR(20) DEFAULT 'Pending' CHECK (payment_status IN ('Paid','Pending')),
  payment_date DATE,
  payment_method VARCHAR(50) DEFAULT 'Bank Transfer',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (teacher_id, month, year)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin','coordinator','teacher','student')),
  name VARCHAR(100),
  ref_id VARCHAR(20),
  must_change_password BOOLEAN DEFAULT FALSE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Coordinators: full operational admin except creating admin/coordinator
-- accounts (Sofia, 2026-12-24). Profile fields mirror teachers; the linked
-- login is users.role='coordinator', username = email, ref_id 'C<id>'.
CREATE TABLE IF NOT EXISTS coordinators (
  coordinator_id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  first_name VARCHAR(100),
  last_name VARCHAR(100),
  guardian_name VARCHAR(100),
  email VARCHAR(100) UNIQUE NOT NULL,
  phone VARCHAR(20) NOT NULL,
  qualification VARCHAR(100),
  specialization VARCHAR(100),
  joining_date DATE,
  salary NUMERIC(10,2) DEFAULT 50000.00,
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','inactive','on-leave')),
  department VARCHAR(50) DEFAULT 'General',
  designation VARCHAR(100),
  address TEXT,
  gender VARCHAR(10) DEFAULT 'Male' CHECK (gender IN ('Male','Female','Other')),
  cnic VARCHAR(30),
  photo TEXT,
  documents TEXT,
  emergency_contact VARCHAR(50),
  emergency_contact_name VARCHAR(100),
  emergency_contact_address TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  event_id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  event_date DATE NOT NULL,
  event_time VARCHAR(10),
  end_date DATE,
  end_time VARCHAR(10),
  category VARCHAR(30) DEFAULT 'Event',
  location VARCHAR(200),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  setting_id SERIAL PRIMARY KEY,
  setting_key VARCHAR(50) UNIQUE NOT NULL,
  setting_value TEXT NOT NULL
);


-- Tasks: coordinator/admin assign tasks to teachers (Sofia, 2026-12-24).
-- Teachers see only their own tasks and update only the status.
CREATE TABLE IF NOT EXISTS tasks (
  task_id SERIAL PRIMARY KEY,
  task_name VARCHAR(200) NOT NULL,
  assigned_teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  due_date DATE NOT NULL,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','In Progress','Completed')),
  created_by INT,
  created_by_role VARCHAR(20),
  created_by_name VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Task History (Sofia, 2026-12-31): one row per task event (created,
-- assigned/reassigned, updated, status_changed, remarks, deleted).
-- task_id is a plain snapshot (no FK) and task/teacher names are copied,
-- so history survives task deletion. src/migrate.js creates the same on
-- live and backfills created/assigned events for existing tasks.
CREATE TABLE IF NOT EXISTS task_history (
  history_id SERIAL PRIMARY KEY,
  task_id INT NOT NULL,
  task_name VARCHAR(200) NOT NULL,
  assigned_teacher_id INT,
  teacher_name VARCHAR(100),
  event_type VARCHAR(30) NOT NULL,
  actor_id INT,
  actor_name VARCHAR(100),
  actor_role VARCHAR(20),
  from_status VARCHAR(20),
  to_status VARCHAR(20),
  remarks TEXT,
  details TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history (task_id, created_at DESC, history_id DESC);
CREATE INDEX IF NOT EXISTS idx_task_history_teacher ON task_history (assigned_teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_history_event ON task_history (event_type, created_at DESC);

-- Attendance Task: ONE teacher per day marks attendance (coordinator/admin
-- assigns; UNIQUE date + upsert replaces that day's teacher).
CREATE TABLE IF NOT EXISTS attendance_assignments (
  assignment_id SERIAL PRIMARY KEY,
  assignment_date DATE NOT NULL UNIQUE,
  teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  assigned_by INT,
  assigned_by_role VARCHAR(20),
  assigned_by_name VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_class ON students(class);
-- Auto roll numbers (LA-0001, …) are unique school-wide; old hand-typed
-- roll numbers are not affected. src/migrate.js applies the same steps to
-- an already-live database on first API request after deploy.
ALTER TABLE students ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS session VARCHAR(20);
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_la_roll_unique
  ON students (roll_no) WHERE roll_no LIKE 'LA-%';
CREATE INDEX IF NOT EXISTS idx_fees_student ON fees(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
CREATE INDEX IF NOT EXISTS idx_attendance_ref ON attendance(type, ref_id);
CREATE INDEX IF NOT EXISTS idx_exams_student ON exams(student_id);
CREATE INDEX IF NOT EXISTS idx_tasks_teacher ON tasks(assigned_teacher_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);

-- Teacher Leave Management (Sofia, 2026-12-27): teacher -> coordinator ->
-- admin final approval. src/migrate.js creates the same on live.
CREATE TABLE IF NOT EXISTS leave_requests (
  leave_id SERIAL PRIMARY KEY,
  teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  leave_type VARCHAR(30) NOT NULL DEFAULT 'Casual Leave',
  duration_type VARCHAR(20) NOT NULL DEFAULT 'Full Day',
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  start_time VARCHAR(10),
  end_time VARCHAR(10),
  reason TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending Coordinator'
    CHECK (status IN ('Pending Coordinator','Pending Admin','Approved','Rejected','Cancelled')),
  coordinator_id INT, coordinator_name VARCHAR(100),
  coordinator_decision VARCHAR(20), coordinator_note TEXT, coordinator_at TIMESTAMPTZ,
  admin_id INT, admin_name VARCHAR(100),
  admin_decision VARCHAR(20), admin_note TEXT, admin_at TIMESTAMPTZ,
  rejected_by_role VARCHAR(20),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Header-bell notifications, one row per recipient user.
CREATE TABLE IF NOT EXISTS notifications (
  notification_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL DEFAULT 'info',
  title VARCHAR(200) NOT NULL,
  message TEXT,
  url VARCHAR(300),
  icon VARCHAR(50) DEFAULT 'fa-bell',
  entity_type VARCHAR(50),
  entity_id VARCHAR(50),
  dedupe_key VARCHAR(200),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON notifications (user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_requests_teacher_status
  ON leave_requests (teacher_id, status);
