const express = require('express');
const attendanceRoutes = express.Router();
const attendanceController = require('../controllers/attendancecontroller');

attendanceRoutes.get('/students', attendanceController.getStdAtt);
attendanceRoutes.post('/students', attendanceController.markStdAtt);
attendanceRoutes.put('/students/:id', attendanceController.updateStdAtt);
attendanceRoutes.delete('/students/:id', attendanceController.deleteStdAtt);

attendanceRoutes.get('/teachers', attendanceController.getTchAtt);
attendanceRoutes.post('/teachers', attendanceController.markTchAtt);
attendanceRoutes.put('/teachers/:id', attendanceController.updateTchAtt);
attendanceRoutes.delete('/teachers/:id', attendanceController.deleteTchAtt);

attendanceRoutes.get('/stats', attendanceController.getStats);

module.exports = attendanceRoutes;
