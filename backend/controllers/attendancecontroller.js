const attModel = require('../models/attendancemodel');

exports.getStdAtt = async (req, res) => {
    try {
        const filters = {
            student_id: req.query.student_id,
            date: req.query.date
        };
        const data = await attModel.getStudentAttendance(filters);
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.markStdAtt = async (req, res) => {
    try {
        const result = await attModel.markStudentAttendance(req.body);
        res.status(201).json({ success: true, msg: 'Student attendance marked successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateStdAtt = async (req, res) => {
    try {
        await attModel.updateStudentAttendance(req.params.id, req.body);
        res.json({ success: true, msg: 'Student attendance updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteStdAtt = async (req, res) => {
    try {
        await attModel.deleteStudentAttendance(req.params.id);
        res.json({ success: true, msg: 'Student attendance deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getTchAtt = async (req, res) => {
    try {
        const filters = {
            teacher_id: req.query.teacher_id,
            date: req.query.date
        };
        const data = await attModel.getTeacherAttendance(filters);
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.markTchAtt = async (req, res) => {
    try {
        const result = await attModel.markTeacherAttendance(req.body);
        res.status(201).json({ success: true, msg: 'Teacher attendance marked successfully', data: result });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateTchAtt = async (req, res) => {
    try {
        await attModel.updateTeacherAttendance(req.params.id, req.body);
        res.json({ success: true, msg: 'Teacher attendance updated successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.deleteTchAtt = async (req, res) => {
    try {
        await attModel.deleteTeacherAttendance(req.params.id);
        res.json({ success: true, msg: 'Teacher attendance deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getStats = async (req, res) => {
    try {
        const stats = await attModel.getStats();
        res.json({ success: true, data: stats });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
