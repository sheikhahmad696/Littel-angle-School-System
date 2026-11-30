const db = require('../config/db');

class ExamModel {
    static async getExams() {
        const [rows] = await db.query('SELECT * FROM exams ORDER BY exam_date DESC');
        return rows || [];
    }

    static async getExamById(id) {
        const [rows] = await db.query('SELECT * FROM exams WHERE exam_id = ?', [id]);
        return rows[0] || null;
    }

    static async createExam(data) {
        const [result] = await db.query('INSERT INTO exams SET ?', [data]);
        return { exam_id: result.insertId };
    }

    static async updateExam(id, data) {
        const [result] = await db.query('UPDATE exams SET ? WHERE exam_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteExam(id) {
        const [result] = await db.query('DELETE FROM exams WHERE exam_id = ?', [id]);
        return result.affectedRows > 0;
    }
}

ExamModel.getExamsCb = (cb) => db.query('SELECT * FROM exams', cb);
ExamModel.createExamCb = (data, cb) => db.query('INSERT INTO exams SET ?', [data], cb);
ExamModel.updateExamCb = (id, data, cb) => db.query('UPDATE exams SET ? WHERE exam_id=?', [data, id], cb);
ExamModel.deleteExamCb = (id, cb) => db.query('DELETE FROM exams WHERE exam_id=?', [id], cb);

module.exports = ExamModel;
