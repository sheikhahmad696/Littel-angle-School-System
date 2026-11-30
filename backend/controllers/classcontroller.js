const classModel = require('../models/classmodel');

exports.getClasses = async (req, res) => {
    try {
        const data = await classModel.getClasses();
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getClassById = async (req, res) => {
    try {
        const data = await classModel.getClassById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Class not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addClass = async (req, res) => {
    try {
        const result = await classModel.createClass(req.body);
        res.status(201).json({ success: true, msg: 'Class added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateClass = async (req, res) => {
    try {
        await classModel.updateClass(req.params.id, req.body);
        res.json({ success: true, msg: 'Class updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteClass = async (req, res) => {
    try {
        await classModel.deleteClass(req.params.id);
        res.json({ success: true, msg: 'Class deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
