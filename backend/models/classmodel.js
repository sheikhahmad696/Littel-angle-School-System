const db = require('../config/db');

class ClassModel {
    static async getClasses() {
        const [rows] = await db.query('SELECT * FROM classes ORDER BY class_name ASC');
        return rows || [];
    }

    static async getClassById(id) {
        const [rows] = await db.query('SELECT * FROM classes WHERE class_id = ?', [id]);
        return rows[0] || null;
    }

    static async createClass(data) {
        const [result] = await db.query('INSERT INTO classes SET ?', [data]);
        return { class_id: result.insertId };
    }

    static async updateClass(id, data) {
        const [result] = await db.query('UPDATE classes SET ? WHERE class_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteClass(id) {
        const [result] = await db.query('DELETE FROM classes WHERE class_id = ?', [id]);
        return result.affectedRows > 0;
    }
}

// Backward compatibility
ClassModel.getClassesCb = (cb) => db.query('SELECT * FROM classes', cb);
ClassModel.createClassCb = (data, cb) => db.query('INSERT INTO classes SET ?', [data], cb);
ClassModel.updateClassCb = (id, data, cb) => db.query('UPDATE classes SET ? WHERE class_id=?', [data, id], cb);
ClassModel.deleteClassCb = (id, cb) => db.query('DELETE FROM classes WHERE class_id=?', [id], cb);

module.exports = ClassModel;
