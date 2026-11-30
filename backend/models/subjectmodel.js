const db = require('../config/db');

class SubjectModel {
    static async getSubjects() {
        const [rows] = await db.query('SELECT * FROM subjects ORDER BY subject_name ASC');
        return rows || [];
    }

    static async getSubjectById(id) {
        const [rows] = await db.query('SELECT * FROM subjects WHERE subject_id = ?', [id]);
        return rows[0] || null;
    }

    static async createSubject(data) {
        const [result] = await db.query('INSERT INTO subjects SET ?', [data]);
        return { subject_id: result.insertId };
    }

    static async updateSubject(id, data) {
        const [result] = await db.query('UPDATE subjects SET ? WHERE subject_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteSubject(id) {
        const [result] = await db.query('DELETE FROM subjects WHERE subject_id = ?', [id]);
        return result.affectedRows > 0;
    }
}

SubjectModel.getSubjectsCb = (cb) => db.query('SELECT * FROM subjects', cb);
SubjectModel.createSubjectCb = (data, cb) => db.query('INSERT INTO subjects SET ?', [data], cb);
SubjectModel.updateSubjectCb = (id, data, cb) => db.query('UPDATE subjects SET ? WHERE subject_id=?', [data, id], cb);
SubjectModel.deleteSubjectCb = (id, cb) => db.query('DELETE FROM subjects WHERE subject_id=?', [id], cb);

module.exports = SubjectModel;
