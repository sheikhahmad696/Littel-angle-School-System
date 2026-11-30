const express = require('express');
const examRoutes = express.Router();
const examController = require('../controllers/examcontroller');

examRoutes.get('/', examController.getExams);
examRoutes.get('/:id', examController.getExamById);
examRoutes.post('/', examController.addExam);
examRoutes.put('/:id', examController.updateExam);
examRoutes.delete('/:id', examController.deleteExam);

module.exports = examRoutes;
