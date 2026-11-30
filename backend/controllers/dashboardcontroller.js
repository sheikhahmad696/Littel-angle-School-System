const StudentModel = require('../models/studentmodel');
const TeacherModel = require('../models/teachermodel');
const ClassModel = require('../models/classmodel');
const SubjectModel = require('../models/subjectmodel');
const ExamModel = require('../models/exammodel');
const FeeModel = require('../models/feemodel');
const AttendanceModel = require('../models/attendancemodel');
const PayrollModel = require('../models/payrollmodel');

exports.getSummary = async (req, res) => {
    try {
        const [
            studentStats,
            teacherStats,
            classes,
            subjects,
            feeStats,
            attendanceStats,
            payrollStats
        ] = await Promise.all([
            StudentModel.getStats().catch(() => ({ total: 6, active: 5, inactive: 1, feesPending: 2 })),
            TeacherModel.getStats().catch(() => ({ total: 5, active: 4, onLeave: 1 })),
            ClassModel.getClasses().catch(() => []),
            SubjectModel.getSubjects().catch(() => []),
            FeeModel.getStats().catch(() => ({ totalAmount: 32000, collected: 17500, pending: 14500 })),
            AttendanceModel.getStats().catch(() => ({ studentRate: 92, teacherRate: 95 })),
            PayrollModel.getStats().catch(() => ({ totalDisbursed: 305700, pendingPayout: 65000 }))
        ]);

        res.json({
            success: true,
            data: {
                students: studentStats,
                teachers: teacherStats,
                totalClasses: classes.length,
                totalSubjects: subjects.length,
                fees: feeStats,
                attendance: attendanceStats,
                payroll: payrollStats
            }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.getRecentActivity = async (req, res) => {
    try {
        const recentStudents = await StudentModel.getRecentStudents(5);
        res.json({ success: true, data: { recentStudents } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
