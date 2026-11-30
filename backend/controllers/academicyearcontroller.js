const yearModel = require('../models/academicyearmodel');

exports.getYears = async (req, res) => {
    try {
        const data = await yearModel.getYears();
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getCurrentYear = async (req, res) => {
    try {
        const data = await yearModel.getCurrentYear();
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getYearById = async (req, res) => {
    try {
        const data = await yearModel.getYearById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Academic year not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addYear = async (req, res) => {
    try {
        const result = await yearModel.createYear(req.body);
        res.status(201).json({ success: true, msg: 'Academic year added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateYear = async (req, res) => {
    try {
        await yearModel.updateYear(req.params.id, req.body);
        res.json({ success: true, msg: 'Academic year updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteYear = async (req, res) => {
    try {
        await yearModel.deleteYear(req.params.id);
        res.json({ success: true, msg: 'Academic year deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
