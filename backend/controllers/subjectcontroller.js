const subjectModel = require('../models/subjectmodel');

exports.getSubjects = async (req, res) => {
    try {
        const data = await subjectModel.getSubjects();
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getSubjectById = async (req, res) => {
    try {
        const data = await subjectModel.getSubjectById(req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Subject not found' });
        res.json({ success: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addSubject = async (req, res) => {
    try {
        const result = await subjectModel.createSubject(req.body);
        res.status(201).json({ success: true, msg: 'Subject added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateSubject = async (req, res) => {
    try {
        await subjectModel.updateSubject(req.params.id, req.body);
        res.json({ success: true, msg: 'Subject updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteSubject = async (req, res) => {
    try {
        await subjectModel.deleteSubject(req.params.id);
        res.json({ success: true, msg: 'Subject deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
