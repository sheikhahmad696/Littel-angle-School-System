const express = require('express');
const classRoutes = express.Router();
const classController = require('../controllers/classcontroller');

classRoutes.get('/', classController.getClasses);
classRoutes.get('/:id', classController.getClassById);
classRoutes.post('/', classController.addClass);
classRoutes.put('/:id', classController.updateClass);
classRoutes.delete('/:id', classController.deleteClass);

module.exports = classRoutes;
