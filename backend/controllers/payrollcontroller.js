const payModel = require('../models/payrollmodel');

exports.getPayroll = async (req, res) => {
    try {
        const filters = {
            month: req.query.month,
            year: req.query.year
        };
        const data = await payModel.getPayroll(filters);
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getPayrollStats = async (req, res) => {
    try {
        const stats = await payModel.getStats();
        res.json({ success: true, data: stats });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getPayrollById = async (req, res) => {
    try {
        const data = await payModel.getPayrollById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Payroll record not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addPayroll = async (req, res) => {
    try {
        const result = await payModel.createPayroll(req.body);
        res.status(201).json({ success: true, msg: 'Payroll added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updatePayroll = async (req, res) => {
    try {
        await payModel.updatePayroll(req.params.id, req.body);
        res.json({ success: true, msg: 'Payroll updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deletePayroll = async (req, res) => {
    try {
        await payModel.deletePayroll(req.params.id);
        res.json({ success: true, msg: 'Payroll deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
