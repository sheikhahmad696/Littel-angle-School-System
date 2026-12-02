const express = require('express');
const { verifyToken } = require('../auth');
const { crud } = require('../crud');
const db = require('../db');

// Self-creating: the live database gets the events table without anyone
// running SQL by hand. Fire-and-forget — a failure must never crash the
// server (the table is also in db/schema.sql for fresh setups / tests).
db.query(`CREATE TABLE IF NOT EXISTS events (
  event_id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  event_date DATE NOT NULL,
  event_time VARCHAR(10),
  location VARCHAR(200),
  created_at TIMESTAMPTZ DEFAULT NOW()
)`).catch(() => {});

const router = express.Router();
router.use(verifyToken);
router.use('/', crud({ table: 'events', idCol: 'event_id', allowed: ['title', 'description', 'event_date', 'event_time', 'location'], orderBy: 'event_date ASC' }));
module.exports = router;
