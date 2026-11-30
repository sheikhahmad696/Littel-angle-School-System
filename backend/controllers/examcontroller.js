const examModel = require('../models/exammodel');

exports.getExams = async (req, res) => {
    try {
        const data = await examModel.getExams();
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getExamById = async (req, res) => {
    try {
        const data = await examModel.getExamById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Exam not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addExam = async (req, res) => {
    try {
        const result = await examModel.createExam(req.body);
        res.status(201).json({ success: true, msg: 'Exam result added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateExam = async (req, res) => {
    try {
        await examModel.updateExam(req.params.id, req.body);
        res.json({ success: true, msg: 'Exam result updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteExam = async (req, res) => {
    try {
        await examModel.deleteExam(req.params.id);
        res.json({ success: true, msg: 'Exam result deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
