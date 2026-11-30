const TeacherModel = require('../models/teachermodel');

exports.getTeachers = async (req, res) => {
    try {
        const filters = {
            status: req.query.status,
            department: req.query.department
        };
        const teachers = await TeacherModel.getAllTeachers(filters);
        res.json(teachers);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getTeacherById = async (req, res) => {
    try {
        const teacher = await TeacherModel.getTeacherById(req.params.id);
        if (!teacher) {
            return res.status(404).json({ success: false, message: 'Teacher not found' });
        }
        res.json({ success: true, data: teacher });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getTeacherStats = async (req, res) => {
    try {
        const stats = await TeacherModel.getStats();
        res.json({ success: true, data: stats });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.addTeacher = async (req, res) => {
    try {
        const result = await TeacherModel.createTeacher(req.body);
        res.status(201).json({ success: true, msg: 'Teacher added successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateTeacher = async (req, res) => {
    try {
        const updated = await TeacherModel.updateTeacher(req.params.id, req.body);
        res.json({ success: true, msg: 'Teacher updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteTeacher = async (req, res) => {
    try {
        const deleted = await TeacherModel.deleteTeacher(req.params.id);
        res.json({ success: true, msg: 'Teacher deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
