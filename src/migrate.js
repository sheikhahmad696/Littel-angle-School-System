// Idempotent, additive schema migration run once per server process
// (first API request after boot / cold start). The project has no migration
// runner — db/schema.sql is applied by `npm run setup-db` — so new columns
// are added here with ADD COLUMN IF NOT EXISTS, which is safe to run on
// every deploy and never touches existing rows. The same columns are also
// declared in db/schema.sql for fresh installs.
const db = require('./db');

const STATEMENTS = [
  // Student photo (JPEG data URL, resized client-side) + academic session
  // shown on the ID card, e.g. '2026-2027'.
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS photo TEXT',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS session VARCHAR(20)',
  // Section-wise student form (Personal / Emergency / Pickup / Admin):
  // name split, B-Form, uploaded documents (JSON data URLs), emergency
  // contact name/address, pickup person, admin notes.
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS first_name VARCHAR(100)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS last_name VARCHAR(100)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS b_form_number VARCHAR(50)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS documents TEXT',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(100)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_address TEXT',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS pickup_person_name VARCHAR(100)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS pickup_person_contact VARCHAR(50)',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS notes TEXT',
  // Section-wise teacher form (Personal / Education / Emergency / Admin):
  // name split, guardian, CNIC, photo, documents (JSON data URLs),
  // emergency contact, portal role, admin notes.
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS first_name VARCHAR(100)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS last_name VARCHAR(100)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(100)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS cnic VARCHAR(30)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS photo TEXT',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS documents TEXT',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS emergency_contact VARCHAR(50)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(100)',
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS emergency_contact_address TEXT',
  "ALTER TABLE teachers ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'teacher'",
  'ALTER TABLE teachers ADD COLUMN IF NOT EXISTS notes TEXT',
  // Section-wise subject form (Subject Information / Assignment).
  // Credit Hours left the UI; its column stays for old rows.
  'ALTER TABLE subjects ADD COLUMN IF NOT EXISTS description TEXT',
  "ALTER TABLE subjects ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'",
  'ALTER TABLE subjects ADD COLUMN IF NOT EXISTS notes TEXT',
  // Section-wise class form (Class Information / Class Incharge):
  // academic year, room number, status, notes. Grade Level values are
  // 'Mont 1' … 'Class 8' for new classes (legacy values kept as-is).
  'ALTER TABLE classes ADD COLUMN IF NOT EXISTS academic_year VARCHAR(50)',
  'ALTER TABLE classes ADD COLUMN IF NOT EXISTS room_number VARCHAR(50)',
  "ALTER TABLE classes ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'",
  'ALTER TABLE classes ADD COLUMN IF NOT EXISTS notes TEXT',
  // Assign Classes to Teachers — lecture system (8 lectures per class,
  // Lecture 1 = Class Incharge, assignments are Lectures 2-8). FK CASCADE
  // so deleting a class/subject/teacher removes its assignments.
  `CREATE TABLE IF NOT EXISTS lecture_assignments (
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
   )`,
  // Events calendar (Google-style month grid): multi-day end date,
  // end time and category for chip colours.
  'ALTER TABLE events ADD COLUMN IF NOT EXISTS end_date DATE',
  'ALTER TABLE events ADD COLUMN IF NOT EXISTS end_time VARCHAR(10)',
  "ALTER TABLE events ADD COLUMN IF NOT EXISTS category VARCHAR(30) DEFAULT 'Event'",
  // Fee voucher office notes (Create Fee Voucher modal).
  'ALTER TABLE fees ADD COLUMN IF NOT EXISTS notes TEXT',
  // Coordinators (full operational admin except creating admin/coordinator
  // accounts): profile table mirroring teachers + 'coordinator' added to the
  // users.role check. Additive only; existing rows untouched.
  `CREATE TABLE IF NOT EXISTS coordinators (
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
   )`,
  'ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check',
  "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','coordinator','teacher','student'))",
  // Tasks + daily Attendance Task (Sofia, 2026-12-24): coordinator/admin
  // assign tasks to teachers; ONE teacher per day marks attendance
  // (UNIQUE assignment_date, upsert replaces). Additive only.
  `CREATE TABLE IF NOT EXISTS tasks (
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
   )`,
  `CREATE TABLE IF NOT EXISTS attendance_assignments (
     assignment_id SERIAL PRIMARY KEY,
     assignment_date DATE NOT NULL UNIQUE,
     teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
     assigned_by INT,
     assigned_by_role VARCHAR(20),
     assigned_by_name VARCHAR(100),
     created_at TIMESTAMPTZ DEFAULT NOW(),
     updated_at TIMESTAMPTZ DEFAULT NOW()
   )`,
  // Last-login tracking for the profile page (additive; existing rows
  // stay NULL and show '—' until their next sign-in).
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ',
  // Auto roll numbers (LA-0001, LA-0002, …) must be unique school-wide.
  // Existing hand-typed roll numbers are untouched by this partial index.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_students_la_roll_unique
     ON students (roll_no) WHERE roll_no LIKE 'LA-%'`,
  // Teacher Leave Management + header-bell notifications (Sofia,
  // 2026-12-27). Additive only; existing rows untouched.
  `CREATE TABLE IF NOT EXISTS leave_requests (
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
   )`,
  `CREATE TABLE IF NOT EXISTS notifications (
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
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
     ON notifications (user_id, dedupe_key)`,
  'CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_leave_requests_teacher_status ON leave_requests (teacher_id, status)',
  // Task History (Sofia, 2026-12-31): one row per task event. task_id is
  // a plain snapshot (no FK) and task/teacher names are copied, so the
  // history survives task deletion. Additive only.
  `CREATE TABLE IF NOT EXISTS task_history (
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
   )`,
  'CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history (task_id, created_at DESC, history_id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_task_history_teacher ON task_history (assigned_teacher_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_task_history_event ON task_history (event_type, created_at DESC)',
  // Backfill existing tasks: created + assigned events at the task's own
  // created_at, from its recorded creator. Past status-change times are
  // unknown, so none are invented. The anti-join keeps this idempotent.
  `INSERT INTO task_history (task_id, task_name, assigned_teacher_id, teacher_name,
       event_type, actor_id, actor_name, actor_role, from_status, to_status, details, created_at)
     SELECT tk.task_id, tk.task_name, tk.assigned_teacher_id, t.name,
       'created', tk.created_by, tk.created_by_name, tk.created_by_role,
       NULL, 'Pending', 'Task created', tk.created_at
       FROM tasks tk LEFT JOIN teachers t ON t.teacher_id = tk.assigned_teacher_id
       LEFT JOIN task_history h ON h.task_id = tk.task_id AND h.event_type = 'created'
      WHERE h.history_id IS NULL`,
  `INSERT INTO task_history (task_id, task_name, assigned_teacher_id, teacher_name,
       event_type, actor_id, actor_name, actor_role, from_status, to_status, details, created_at)
     SELECT tk.task_id, tk.task_name, tk.assigned_teacher_id, t.name,
       'assigned', tk.created_by, tk.created_by_name, tk.created_by_role,
       NULL, 'Pending',
       CASE WHEN t.name IS NULL THEN 'Task assigned' ELSE 'Assigned to ' || t.name END,
       tk.created_at
       FROM tasks tk LEFT JOIN teachers t ON t.teacher_id = tk.assigned_teacher_id
       LEFT JOIN task_history h ON h.task_id = tk.task_id AND h.event_type = 'assigned'
      WHERE h.history_id IS NULL`,
];

let migrationPromise = null;

function ensureSchema() {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      for (const sql of STATEMENTS) {
        try {
          await db.query(sql);
        } catch (e) {
          // A failed index (e.g. pre-existing duplicate LA rolls) must not
          // take the whole API down; column failures will surface as a
          // clear error on the student routes that need them.
          console.error('Schema migration step failed:', e.message);
        }
      }
    })();
  }
  return migrationPromise;
}

module.exports = { ensureSchema, STATEMENTS };
