const express = require('express');
const router = express.Router();
const studentController = require('../controllers/studentcontroller');

// GET routes
router.get('/', studentController.getAllStudents);
router.get('/stats', studentController.getStats);
router.get('/recent', studentController.getRecentStudents);
router.get('/classes', studentController.getClasses);
router.get('/:id', studentController.getStudent);

// POST routes
router.post('/', studentController.createStudent);

// PUT routes
router.put('/:id', studentController.updateStudent);
router.put('/:id/toggle-status', studentController.toggleStatus);

// DELETE routes
router.delete('/:id', studentController.deleteStudent);

module.exports = router;