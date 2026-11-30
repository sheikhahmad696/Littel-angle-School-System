const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'subjects', idCol: 'subject_id', allowed: ['subject_name', 'subject_code', 'class_id', 'class_name', 'teacher_id', 'teacher_name', 'credit_hours', 'type'], searchCols: ['subject_name', 'subject_code'] }));
module.exports = router;
