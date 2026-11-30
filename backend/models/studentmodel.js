// studentmodel.js - update to use promise-based queries
const db = require('../config/db');

class StudentModel {
    static async getAllStudents(page = 1, limit = 5, filters = {}) {
        const offset = (page - 1) * limit;
        let query = 'SELECT * FROM students WHERE 1=1';
        let countQuery = 'SELECT COUNT(*) as total FROM students WHERE 1=1';
        const params = [];
        
        if (filters.class) {
            query += ' AND class = ?';
            countQuery += ' AND class = ?';
            params.push(filters.class);
        }
        
        if (filters.status) {
            query += ' AND status = ?';
            countQuery += ' AND status = ?';
            params.push(filters.status);
        }
        
        if (filters.search) {
            query += ' AND (name LIKE ? OR student_id LIKE ? OR parent_name LIKE ? OR contact LIKE ?)';
            countQuery += ' AND (name LIKE ? OR student_id LIKE ? OR parent_name LIKE ? OR contact LIKE ?)';
            const searchTerm = `%${filters.search}%`;
            params.push(searchTerm, searchTerm, searchTerm, searchTerm);
        }
        
        query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
        params.push(parseInt(limit), parseInt(offset));
        
        const [students] = await db.query(query, params);
        
        const countParams = params.slice(0, params.length - 2);
        const [totalResult] = await db.query(countQuery, countParams);
        const total = totalResult[0].total;
        
        return {
            students,
            total,
            page: parseInt(page),
            totalPages: Math.ceil(total / parseInt(limit))
        };
    }
    
    static async getStudentById(studentId) {
        const [rows] = await db.query('SELECT * FROM students WHERE student_id = ?', [studentId]);
        return rows[0];
    }
    
    static async createStudent(studentData) {
        const {
            name, class: className, roll_no, parent_name, contact,
            email, address, gender, dob, blood_group, admission_date,
            previous_school, father_occupation, mother_name, emergency_contact,
            status = 'active'
        } = studentData;
        
        // Generate student ID
        const [count] = await db.query('SELECT COUNT(*) as count FROM students');
        const studentId = `ST${String(count[0].count + 1).padStart(3, '0')}`;
        
        const [result] = await db.query(
            `INSERT INTO students (student_id, name, class, roll_no, parent_name, contact, 
             email, address, gender, dob, blood_group, admission_date, previous_school,
             father_occupation, mother_name, emergency_contact, status, attendance, fees_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 85, 'Pending')`,
            [studentId, name, className, roll_no, parent_name, contact, email, address,
             gender, dob, blood_group, admission_date, previous_school, father_occupation,
             mother_name, emergency_contact, status]
        );
        
        return { id: result.insertId, student_id: studentId };
    }
    
    static async updateStudent(studentId, studentData) {
        const fields = [];
        const values = [];
        
        const allowedFields = ['name', 'class', 'roll_no', 'parent_name', 'contact', 
                               'email', 'address', 'gender', 'dob', 'blood_group',
                               'admission_date', 'previous_school', 'father_occupation',
                               'mother_name', 'emergency_contact', 'status'];
        
        for (const field of allowedFields) {
            if (studentData[field] !== undefined) {
                fields.push(`${field} = ?`);
                values.push(studentData[field]);
            }
        }
        
        if (fields.length === 0) return false;
        
        values.push(studentId);
        const [result] = await db.query(
            `UPDATE students SET ${fields.join(', ')} WHERE student_id = ?`,
            values
        );
        
        return result.affectedRows > 0;
    }
    
    static async deleteStudent(studentId) {
        const [result] = await db.query('DELETE FROM students WHERE student_id = ?', [studentId]);
        return result.affectedRows > 0;
    }
    
    static async toggleStatus(studentId) {
        const student = await this.getStudentById(studentId);
        if (!student) return null;
        
        const newStatus = student.status === 'active' ? 'inactive' : 'active';
        const [result] = await db.query(
            'UPDATE students SET status = ? WHERE student_id = ?',
            [newStatus, studentId]
        );
        
        return { success: result.affectedRows > 0, newStatus };
    }
    
    static async getStats() {
        const [total] = await db.query('SELECT COUNT(*) as count FROM students');
        const [active] = await db.query('SELECT COUNT(*) as count FROM students WHERE status = "active"');
        const [inactive] = await db.query('SELECT COUNT(*) as count FROM students WHERE status = "inactive"');
        const [feesPending] = await db.query('SELECT COUNT(*) as count FROM students WHERE fees_status = "Pending"');
        
        return {
            total: total[0].count,
            active: active[0].count,
            inactive: inactive[0].count,
            feesPending: feesPending[0].count
        };
    }
    
    static async getRecentStudents(limit = 5) {
        const [rows] = await db.query(
            'SELECT student_id, name, class, parent_name, contact, status FROM students ORDER BY created_at DESC LIMIT ?',
            [parseInt(limit)]
        );
        return rows;
    }
    
    static async getClasses() {
        const [rows] = await db.query('SELECT class_name as class FROM classes ORDER BY class_name');
        return rows;
    }
}

module.exports = StudentModel;