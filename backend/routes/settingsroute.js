const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingscontroller');

router.get('/', settingsController.getSettings);
router.put('/', settingsController.updateSettings);
router.post('/', settingsController.updateSettings);

module.exports = router;
