const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'classes', idCol: 'class_id', allowed: ['class_name', 'grade_level', 'section', 'capacity', 'max_students', 'class_teacher', 'class_teacher_id'], searchCols: ['class_name'], orderBy: 'class_name' }));
module.exports = router;
