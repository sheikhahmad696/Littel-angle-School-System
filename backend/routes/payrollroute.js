const express = require('express');
const payrollRoutes = express.Router();
const payrollController = require('../controllers/payrollcontroller');

payrollRoutes.get('/', payrollController.getPayroll);
payrollRoutes.get('/stats', payrollController.getPayrollStats);
payrollRoutes.get('/:id', payrollController.getPayrollById);
payrollRoutes.post('/', payrollController.addPayroll);
payrollRoutes.put('/:id', payrollController.updatePayroll);
payrollRoutes.delete('/:id', payrollController.deletePayroll);

module.exports = payrollRoutes;
