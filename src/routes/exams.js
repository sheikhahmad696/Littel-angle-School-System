const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'exams', idCol: 'exam_id', allowed: ['exam_name', 'class_id', 'class_name', 'subject_id', 'subject_name', 'student_id', 'student_name', 'marks_obtained', 'total_marks', 'grade', 'exam_date', 'status'], searchCols: ['exam_name', 'student_name'] }));
module.exports = router;
