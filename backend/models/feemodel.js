const db = require('../config/db');

class FeeModel {
    static async getFees(filters = {}) {
        let query = 'SELECT * FROM fees WHERE 1=1';
        const params = [];

        if (filters.status) {
            query += ' AND status = ?';
            params.push(filters.status);
        }
        if (filters.student_id) {
            query += ' AND student_id = ?';
            params.push(filters.student_id);
        }

        const [rows] = await db.query(query, params);
        return rows || [];
    }

    static async getFeeById(id) {
        const [rows] = await db.query('SELECT * FROM fees WHERE fee_id = ?', [id]);
        return rows[0] || null;
    }

    static async createFee(data) {
        const [result] = await db.query('INSERT INTO fees SET ?', [data]);
        return { fee_id: result.insertId };
    }

    static async updateFee(id, data) {
        const [result] = await db.query('UPDATE fees SET ? WHERE fee_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deleteFee(id) {
        const [result] = await db.query('DELETE FROM fees WHERE fee_id = ?', [id]);
        return result.affectedRows > 0;
    }

    static async getStats() {
        const fees = await this.getFees();
        const totalAmount = fees.reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0);
        const collected = fees.filter(f => f.status === 'Paid').reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0);
        const pending = fees.filter(f => f.status === 'Pending').reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0);
        return { totalAmount, collected, pending, totalVouchers: fees.length };
    }
}

FeeModel.getFeesCb = (cb) => db.query('SELECT * FROM fees', cb);
FeeModel.createFeeCb = (data, cb) => db.query('INSERT INTO fees SET ?', [data], cb);
FeeModel.updateFeeCb = (id, data, cb) => db.query('UPDATE fees SET ? WHERE fee_id=?', [data, id], cb);
FeeModel.deleteFeeCb = (id, cb) => db.query('DELETE FROM fees WHERE fee_id=?', [id], cb);

module.exports = FeeModel;
