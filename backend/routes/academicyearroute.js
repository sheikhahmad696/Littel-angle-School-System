const express = require('express');
const yearRoutes = express.Router();
const yearController = require('../controllers/academicyearcontroller');

yearRoutes.get('/', yearController.getYears);
yearRoutes.get('/current', yearController.getCurrentYear);
yearRoutes.get('/:id', yearController.getYearById);
yearRoutes.post('/', yearController.addYear);
yearRoutes.put('/:id', yearController.updateYear);
yearRoutes.delete('/:id', yearController.deleteYear);

module.exports = yearRoutes;
