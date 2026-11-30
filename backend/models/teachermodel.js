const db = require('../config/db');

class TeacherModel {
    static async getAllTeachers(filters = {}) {
        let query = 'SELECT * FROM teachers WHERE 1=1';
        const params = [];

        if (filters.status) {
            query += ' AND status = ?';
            params.push(filters.status);
        }
        if (filters.department) {
            query += ' AND department = ?';
            params.push(filters.department);
        }

        const [teachers] = await db.query(query, params);
        return teachers || [];
    }

    static async getTeacherById(id) {
        const [rows] = await db.query('SELECT * FROM teachers WHERE teacher_id = ?', [id]);
        return rows[0] || null;
    }

    static async createTeacher(data) {
        const [result] = await db.query('INSERT INTO teachers SET ?', [data]);
        return { teacher_id: result.insertId };
    }

    static async updateTeacher(id, data) {
        const [result] = await db.query('UPDATE teachers SET ? WHERE teacher_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteTeacher(id) {
        const [result] = await db.query('DELETE FROM teachers WHERE teacher_id = ?', [id]);
        return result.affectedRows > 0;
    }

    static async getStats() {
        const teachers = await this.getAllTeachers();
        const active = teachers.filter(t => t.status === 'active').length;
        const onLeave = teachers.filter(t => t.status === 'on-leave').length;
        const total = teachers.length;
        return { total, active, onLeave };
    }
}

// Backward compatibility for callback-style
TeacherModel.getAllTeachersCb = (cb) => db.query('SELECT * FROM teachers', cb);
TeacherModel.createTeacherCb = (data, cb) => db.query('INSERT INTO teachers SET ?', [data], cb);
TeacherModel.updateTeacherCb = (id, data, cb) => db.query('UPDATE teachers SET ? WHERE teacher_id=?', [data, id], cb);
TeacherModel.deleteTeacherCb = (id, cb) => db.query('DELETE FROM teachers WHERE teacher_id=?', [id], cb);

module.exports = TeacherModel;
