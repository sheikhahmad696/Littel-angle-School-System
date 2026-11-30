const express = require('express');
const subjectRoutes = express.Router();
const subjectController = require('../controllers/subjectcontroller');

subjectRoutes.get('/', subjectController.getSubjects);
subjectRoutes.get('/:id', subjectController.getSubjectById);
subjectRoutes.post('/', subjectController.addSubject);
subjectRoutes.put('/:id', subjectController.updateSubject);
subjectRoutes.delete('/:id', subjectController.deleteSubject);

module.exports = subjectRoutes;
