const db = require('../config/db');

class AcademicYearModel {
    static async getYears() {
        const [rows] = await db.query('SELECT * FROM academicyear ORDER BY academic_year_id DESC');
        return rows || [];
    }

    static async getCurrentYear() {
        const [rows] = await db.query('SELECT * FROM academicyear WHERE is_current = 1');
        return rows[0] || null;
    }

    static async getYearById(id) {
        const [rows] = await db.query('SELECT * FROM academicyear WHERE academic_year_id = ?', [id]);
        return rows[0] || null;
    }

    static async createYear(data) {
        if (data.is_current) {
            await db.query('UPDATE academicyear SET is_current = 0');
        }
        const [result] = await db.query('INSERT INTO academicyear SET ?', [data]);
        return { academic_year_id: result.insertId };
    }

    static async updateYear(id, data) {
        if (data.is_current) {
            await db.query('UPDATE academicyear SET is_current = 0');
        }
        const [result] = await db.query('UPDATE academicyear SET ? WHERE academic_year_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteYear(id) {
        const [result] = await db.query('DELETE FROM academicyear WHERE academic_year_id = ?', [id]);
        return result.affectedRows > 0;
    }
}

module.exports = AcademicYearModel;
