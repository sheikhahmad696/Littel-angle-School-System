const express = require('express');
const router = express.Router();
const dashboardController = require('../controllers/dashboardcontroller');

router.get('/summary', dashboardController.getSummary);
router.get('/stats', dashboardController.getSummary);
router.get('/recent', dashboardController.getRecentActivity);

module.exports = router;
