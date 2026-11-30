const feeModel = require('../models/feemodel');

exports.getFees = async (req, res) => {
    try {
        const filters = {
            status: req.query.status,
            student_id: req.query.student_id
        };
        const data = await feeModel.getFees(filters);
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getFeeStats = async (req, res) => {
    try {
        const stats = await feeModel.getStats();
        res.json({ success: true, data: stats });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getFeeById = async (req, res) => {
    try {
        const data = await feeModel.getFeeById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Fee voucher not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addFee = async (req, res) => {
    try {
        const result = await feeModel.createFee(req.body);
        res.status(201).json({ success: true, msg: 'Fee voucher added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateFee = async (req, res) => {
    try {
        await feeModel.updateFee(req.params.id, req.body);
        res.json({ success: true, msg: 'Fee voucher updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteFee = async (req, res) => {
    try {
        await feeModel.deleteFee(req.params.id);
        res.json({ success: true, msg: 'Fee voucher deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
