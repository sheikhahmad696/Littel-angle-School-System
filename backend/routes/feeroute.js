const express = require('express');
const feeRoutes = express.Router();
const feeController = require('../controllers/feecontroller');

feeRoutes.get('/', feeController.getFees);
feeRoutes.get('/stats', feeController.getFeeStats);
feeRoutes.get('/:id', feeController.getFeeById);
feeRoutes.post('/', feeController.addFee);
feeRoutes.put('/:id', feeController.updateFee);
feeRoutes.delete('/:id', feeController.deleteFee);

module.exports = feeRoutes;
