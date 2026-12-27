const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const { resolveTeacherId } = require('../teacherScope');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'payroll', idCol: 'payroll_id', allowed: ['teacher_id', 'teacher_name', 'month', 'year', 'basic_salary', 'allowances', 'deductions', 'net_salary', 'payment_status', 'payment_date', 'payment_method'], searchCols: ['teacher_name'],
  // Teacher: own salary records only, never another teacher's pay.
  scopeWhere: async (req, params) => {
    if (req.user.role === 'student') return 'FALSE';
    if (req.user.role !== 'teacher') return null;
    const tid = await resolveTeacherId(req.user);
    if (!tid) return 'FALSE';
    params.push(tid);
    return `teacher_id = $${params.length}`;
  } }));
module.exports = router;
