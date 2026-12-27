const express = require('express');
const { verifyToken, checkRole } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
// Salary & Payroll was removed from the TEACHER portal (Sofia,
// 2026-12-27): payroll is admin/coordinator office data only.
router.use(checkRole('admin', 'coordinator'));
router.use('/', crud({ table: 'payroll', idCol: 'payroll_id', allowed: ['teacher_id', 'teacher_name', 'month', 'year', 'basic_salary', 'allowances', 'deductions', 'net_salary', 'payment_status', 'payment_date', 'payment_method'], searchCols: ['teacher_name'] }));
module.exports = router;
