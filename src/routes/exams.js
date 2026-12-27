const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
// Exams were removed from the TEACHER portal (Sofia, 2026-12-27): teacher
// API access is blocked outright. Admin/coordinator keep full access and
// students still see only their own results.
router.use((req, res, next) => {
  if (req.user.role === 'teacher') {
    return res.status(403).json({ success: false, message: 'Exams are not available in the teacher portal.' });
  }
  return next();
});
router.use('/', crud({ table: 'exams', idCol: 'exam_id', allowed: ['exam_name', 'class_id', 'class_name', 'subject_id', 'subject_name', 'student_id', 'student_name', 'marks_obtained', 'total_marks', 'grade', 'exam_date', 'status'], searchCols: ['exam_name', 'student_name'],
  scopeWhere: async (req, params) => {
    if (req.user.role === 'student') {
      params.push(req.user.ref_id || '');
      return `student_id = $${params.length}`;
    }
    return null;
  } }));
module.exports = router;
