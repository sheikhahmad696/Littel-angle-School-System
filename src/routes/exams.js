const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const { teacherScope } = require('../teacherScope');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'exams', idCol: 'exam_id', allowed: ['exam_name', 'class_id', 'class_name', 'subject_id', 'subject_name', 'student_id', 'student_name', 'marks_obtained', 'total_marks', 'grade', 'exam_date', 'status'], searchCols: ['exam_name', 'student_name'],
  // Teacher: exams in own classes/subjects only. Student: own results only.
  scopeWhere: async (req, params) => {
    if (req.user.role === 'student') {
      params.push(req.user.ref_id || '');
      return `student_id = $${params.length}`;
    }
    if (req.user.role !== 'teacher') return null;
    const scope = await teacherScope(req.user);
    if (!scope.teacherId) return 'FALSE';
    const parts = [];
    if (scope.classIds.length) {
      const ph = scope.classIds.map((id) => { params.push(id); return `$${params.length}`; });
      parts.push(`class_id IN (${ph.join(',')})`);
    }
    if (scope.classNames.length) {
      const ph = scope.classNames.map((n) => { params.push(n); return `$${params.length}`; });
      parts.push(`class_name IN (${ph.join(',')})`);
    }
    if (scope.subjectIds.length) {
      const ph = scope.subjectIds.map((id) => { params.push(id); return `$${params.length}`; });
      parts.push(`subject_id IN (${ph.join(',')})`);
    }
    return parts.length ? `(${parts.join(' OR ')})` : 'FALSE';
  } }));
module.exports = router;
