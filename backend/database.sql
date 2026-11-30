-- ================================================================
-- The Little Angel School System - Complete Database Schema & Seed
-- ================================================================

CREATE DATABASE IF NOT EXISTS student_management;
USE student_management;

-- 1. Academic Year Table
CREATE TABLE IF NOT EXISTS academicyear (
    academic_year_id INT PRIMARY KEY AUTO_INCREMENT,
    year_name VARCHAR(50) NOT NULL,
    start_date DATE,
    end_date DATE,
    is_current TINYINT(1) DEFAULT 0,
    status VARCHAR(20) DEFAULT 'Active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Teachers Table
CREATE TABLE IF NOT EXISTS teachers (
    teacher_id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    phone VARCHAR(20) NOT NULL,
    qualification VARCHAR(100),
    specialization VARCHAR(100),
    joining_date DATE,
    salary DECIMAL(10,2) DEFAULT 50000.00,
    status ENUM('active', 'inactive', 'on-leave') DEFAULT 'active',
    department VARCHAR(50) DEFAULT 'General',
    address TEXT,
    gender ENUM('Male', 'Female', 'Other') DEFAULT 'Male',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 3. Classes Table
CREATE TABLE IF NOT EXISTS classes (
    class_id INT PRIMARY KEY AUTO_INCREMENT,
    class_name VARCHAR(20) NOT NULL UNIQUE,
    grade_level VARCHAR(50),
    section VARCHAR(10) DEFAULT 'A',
    capacity INT DEFAULT 30,
    max_students INT DEFAULT 30,
    class_teacher VARCHAR(100),
    class_teacher_id INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Students Table
CREATE TABLE IF NOT EXISTS students (
    id INT PRIMARY KEY AUTO_INCREMENT,
    student_id VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    class VARCHAR(20) NOT NULL,
    roll_no VARCHAR(20) NOT NULL,
    parent_name VARCHAR(100) NOT NULL,
    contact VARCHAR(20) NOT NULL,
    email VARCHAR(100),
    address TEXT,
    gender ENUM('Male', 'Female', 'Other') DEFAULT 'Male',
    dob DATE,
    blood_group VARCHAR(5),
    admission_date DATE,
    previous_school VARCHAR(200),
    father_occupation VARCHAR(100),
    mother_name VARCHAR(100),
    emergency_contact VARCHAR(20),
    attendance INT DEFAULT 85,
    fees_status ENUM('Paid', 'Pending') DEFAULT 'Pending',
    status ENUM('active', 'inactive') DEFAULT 'active',
    photo VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 5. Subjects Table
CREATE TABLE IF NOT EXISTS subjects (
    subject_id INT PRIMARY KEY AUTO_INCREMENT,
    subject_name VARCHAR(100) NOT NULL,
    subject_code VARCHAR(20) UNIQUE NOT NULL,
    class_id INT,
    class_name VARCHAR(20),
    teacher_id INT,
    teacher_name VARCHAR(100),
    credit_hours INT DEFAULT 3,
    type VARCHAR(20) DEFAULT 'Core',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. Exams & Results Table
CREATE TABLE IF NOT EXISTS exams (
    exam_id INT PRIMARY KEY AUTO_INCREMENT,
    result_id INT,
    exam_name VARCHAR(100) NOT NULL,
    class_id INT,
    class_name VARCHAR(20),
    subject_id INT,
    subject_name VARCHAR(100),
    student_id VARCHAR(20),
    student_name VARCHAR(100),
    marks_obtained DECIMAL(5,2),
    total_marks DECIMAL(5,2) DEFAULT 100.00,
    grade VARCHAR(5),
    exam_date DATE,
    status VARCHAR(20) DEFAULT 'Scheduled',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. Fees Table
CREATE TABLE IF NOT EXISTS fees (
    fee_id INT PRIMARY KEY AUTO_INCREMENT,
    voucher_id INT,
    student_id VARCHAR(20) NOT NULL,
    student_name VARCHAR(100),
    class_name VARCHAR(20),
    month VARCHAR(20) NOT NULL,
    year INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    fine_amount DECIMAL(10,2) DEFAULT 0.00,
    total_amount DECIMAL(10,2),
    due_date DATE,
    payment_date DATE,
    payment_method ENUM('Cash', 'Online', 'Cheque', 'Bank Transfer') DEFAULT 'Cash',
    status ENUM('Paid', 'Pending', 'Overdue') DEFAULT 'Pending',
    transaction_id VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. Attendance Table
CREATE TABLE IF NOT EXISTS attendance (
    attendance_id INT PRIMARY KEY AUTO_INCREMENT,
    type ENUM('student', 'teacher') DEFAULT 'student',
    ref_id VARCHAR(20) NOT NULL,
    name VARCHAR(100),
    class_name VARCHAR(20),
    date DATE NOT NULL,
    status ENUM('present', 'absent', 'late', 'leave') NOT NULL,
    remarks VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_daily_attendance (type, ref_id, date)
);

-- 9. Payroll Table
CREATE TABLE IF NOT EXISTS payroll (
    payroll_id INT PRIMARY KEY AUTO_INCREMENT,
    teacher_id INT NOT NULL,
    teacher_name VARCHAR(100),
    month VARCHAR(20) NOT NULL,
    year INT NOT NULL,
    basic_salary DECIMAL(10,2) NOT NULL,
    allowances DECIMAL(10,2) DEFAULT 0.00,
    deductions DECIMAL(10,2) DEFAULT 0.00,
    net_salary DECIMAL(10,2) NOT NULL,
    payment_status ENUM('Paid', 'Pending') DEFAULT 'Pending',
    payment_date DATE,
    payment_method VARCHAR(50) DEFAULT 'Bank Transfer',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. Users Table (Authentication)
CREATE TABLE IF NOT EXISTS users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role ENUM('admin', 'teacher', 'student') NOT NULL,
    name VARCHAR(100),
    ref_id VARCHAR(20),
    last_login TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 11. System Settings Table
CREATE TABLE IF NOT EXISTS settings (
    setting_id INT PRIMARY KEY AUTO_INCREMENT,
    setting_key VARCHAR(50) UNIQUE NOT NULL,
    setting_value TEXT NOT NULL
);

-- ================================================================
-- Sample Seed Data
-- ================================================================

-- Academic Years
INSERT INTO academicyear (year_name, start_date, end_date, is_current, status) VALUES 
('2024-2025', '2024-04-01', '2025-03-31', 0, 'Completed'),
('2025-2026', '2025-04-01', '2026-03-31', 1, 'Active'),
('2026-2027', '2026-04-01', '2027-03-31', 0, 'Upcoming')
ON DUPLICATE KEY UPDATE year_name = VALUES(year_name);

-- Teachers
INSERT INTO teachers (teacher_id, name, email, phone, qualification, specialization, joining_date, salary, status, department) VALUES
(1, 'Prof. Muhammad Ahmed', 'ahmed.khan@school.edu', '+92 300 1122334', 'M.Sc. Mathematics', 'Advanced Calculus', '2018-08-15', 75000, 'active', 'Mathematics'),
(2, 'Dr. Sarah Wilson', 'sarah.wilson@school.edu', '+92 321 4455667', 'Ph.D. Physics', 'Quantum Mechanics', '2019-09-01', 85000, 'active', 'Science'),
(3, 'Mr. Tariq Mahmood', 'tariq.m@school.edu', '+92 333 7788990', 'M.A. English Literature', 'Linguistics', '2020-01-10', 65000, 'active', 'Languages'),
(4, 'Ms. Hina Qureshi', 'hina.q@school.edu', '+92 345 9900112', 'MS Computer Science', 'Information Technology', '2021-03-01', 70000, 'active', 'Computer Science'),
(5, 'Mr. Khalid Rehman', 'khalid.r@school.edu', '+92 312 3344556', 'M.Sc. Chemistry', 'Organic Chemistry', '2020-07-20', 68000, 'on-leave', 'Science')
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- Classes
INSERT INTO classes (class_id, class_name, grade_level, section, capacity, max_students, class_teacher, class_teacher_id) VALUES 
(1, '5A', 'Grade 5', 'A', 30, 30, 'Prof. Muhammad Ahmed', 1),
(2, '6B', 'Grade 6', 'B', 35, 35, 'Ms. Hina Qureshi', 4),
(3, '7C', 'Grade 7', 'C', 30, 30, 'Mr. Tariq Mahmood', 3),
(4, '8B', 'Grade 8', 'B', 35, 35, 'Dr. Sarah Wilson', 2),
(5, '10A', 'Grade 10', 'A', 40, 40, 'Prof. Muhammad Ahmed', 1)
ON DUPLICATE KEY UPDATE class_name = VALUES(class_name);

-- Students
INSERT INTO students (student_id, name, class, roll_no, parent_name, contact, email, address, gender, dob, blood_group, admission_date, previous_school, status, attendance, fees_status) VALUES
('ST001', 'Ali Khan', '5A', '1234', 'Mr. Imran Khan', '+92 300 1234567', 'ali@example.com', 'House 12, Street 4, Islamabad', 'Male', '2012-05-14', 'B+', '2022-04-01', 'City School', 'active', 92, 'Paid'),
('ST002', 'Fatima Ahmed', '8B', '5678', 'Mr. Ahmed Raza', '+92 321 9876543', 'fatima@example.com', 'Block C, Model Town, Lahore', 'Female', '2009-08-22', 'O+', '2021-04-01', 'Beaconhouse School', 'active', 95, 'Paid'),
('ST003', 'Usman Ali', '10A', '9012', 'Mr. Ali Raza', '+92 333 5557777', 'usman@example.com', 'Gulberg III, Lahore', 'Male', '2007-11-03', 'A+', '2019-04-01', 'Army Public School', 'inactive', 78, 'Pending'),
('ST004', 'Ayesha Malik', '7C', '3456', 'Mr. Malik Saeed', '+92 345 2223344', 'ayesha@example.com', 'F-8/2, Islamabad', 'Female', '2010-02-18', 'AB+', '2023-04-01', 'Roots Millennium', 'active', 96, 'Paid'),
('ST005', 'Hamza Ahmed', '10A', '11', 'Mr. Tariq Ahmed', '03129876543', 'hamza@example.com', 'DHA Phase 5, Karachi', 'Male', '2007-06-30', 'O-', '2019-04-01', 'Karachi Grammar', 'active', 98, 'Pending')
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- Users
INSERT INTO users (username, email, password, role, name, ref_id) VALUES
('admin', 'admin@school.com', '$2a$10$wN1QeY9uLgKx8y0k4J5H7ee8P2o6A6P5r7K4m4A4k4B4C4D4E4F4G', 'admin', 'Super Administrator', 'ADM001'),
('ahmed.khan', 'ahmed.khan@school.edu', '$2a$10$wN1QeY9uLgKx8y0k4J5H7ee8P2o6A6P5r7K4m4A4k4B4C4D4E4F4G', 'teacher', 'Prof. Muhammad Ahmed', '1'),
('ali.khan', 'ali@example.com', '$2a$10$wN1QeY9uLgKx8y0k4J5H7ee8P2o6A6P5r7K4m4A4k4B4C4D4E4F4G', 'student', 'Ali Khan', 'ST001')
ON DUPLICATE KEY UPDATE username = VALUES(username);
