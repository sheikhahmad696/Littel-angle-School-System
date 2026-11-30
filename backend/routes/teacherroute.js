const express = require('express');
const teacherRoutes = express.Router();
const teacherController = require('../controllers/teachercontroller');

teacherRoutes.get('/', teacherController.getTeachers);
teacherRoutes.get('/stats', teacherController.getTeacherStats);
teacherRoutes.get('/:id', teacherController.getTeacherById);
teacherRoutes.post('/', teacherController.addTeacher);
teacherRoutes.put('/:id', teacherController.updateTeacher);
teacherRoutes.delete('/:id', teacherController.deleteTeacher);

module.exports = teacherRoutes;
