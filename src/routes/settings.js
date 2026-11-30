const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'settings', idCol: 'setting_id', allowed: ['setting_key', 'setting_value'], searchCols: ['setting_key'] }));
module.exports = router;
