const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const { ok, asyncHandler } = require('../utils');
const router = express.Router();
router.use(verifyToken);
router.get('/current', asyncHandler(async (req, res) => {
  const { rows } = await db.query("SELECT * FROM academic_year WHERE is_current = TRUE ORDER BY academic_year_id DESC LIMIT 1");
  return ok(res, rows[0] || null);
}));
router.use('/', crud({ table: 'academic_year', idCol: 'academic_year_id', allowed: ['year_name', 'start_date', 'end_date', 'is_current', 'status'], searchCols: ['year_name'], orderBy: 'year_name DESC' }));
module.exports = router;
