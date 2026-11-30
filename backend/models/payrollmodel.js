const db = require('../config/db');

class PayrollModel {
    static async getPayroll(filters = {}) {
        let query = 'SELECT * FROM payroll WHERE 1=1';
        const params = [];
        if (filters.month) {
            query += ' AND month = ?';
            params.push(filters.month);
        }
        if (filters.year) {
            query += ' AND year = ?';
            params.push(filters.year);
        }
        const [rows] = await db.query(query, params);
        return rows || [];
    }

    static async getPayrollById(id) {
        const [rows] = await db.query('SELECT * FROM payroll WHERE payroll_id = ?', [id]);
        return rows[0] || null;
    }

    static async createPayroll(data) {
        const [result] = await db.query('INSERT INTO payroll SET ?', [data]);
        return { payroll_id: result.insertId };
    }

    static async updatePayroll(id, data) {
        const [result] = await db.query('UPDATE payroll SET ? WHERE payroll_id = ?', [data, id]);
        return result.affectedRows > 0;
    }

    static async deletePayroll(id) {
        const [result] = await db.query('DELETE FROM payroll WHERE payroll_id = ?', [id]);
        return result.affectedRows > 0;
    }

    static async getStats() {
        const records = await this.getPayroll();
        const totalDisbursed = records.filter(p => p.payment_status === 'Paid').reduce((sum, p) => sum + (parseFloat(p.net_salary) || 0), 0);
        const pendingPayout = records.filter(p => p.payment_status === 'Pending').reduce((sum, p) => sum + (parseFloat(p.net_salary) || 0), 0);
        return { totalDisbursed, pendingPayout, totalRecords: records.length };
    }
}

PayrollModel.getPayrollCb = (cb) => db.query('SELECT * FROM payroll', cb);
PayrollModel.createPayrollCb = (data, cb) => db.query('INSERT INTO payroll SET ?', [data], cb);
PayrollModel.updatePayrollCb = (id, data, cb) => db.query('UPDATE payroll SET ? WHERE payroll_id=?', [data, id], cb);
PayrollModel.deletePayrollCb = (id, cb) => db.query('DELETE FROM payroll WHERE payroll_id=?', [id], cb);

module.exports = PayrollModel;
