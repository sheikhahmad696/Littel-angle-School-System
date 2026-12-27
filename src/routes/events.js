const express = require('express');
const { verifyToken, checkRole } = require('../auth');
const db = require('../db');
const { ok, fail, asyncHandler, pageParams } = require('../utils');
const { notifyAll } = require('../notifications');

function eventPayload(kind, row, actorId) {
  const date = String(row.event_date).slice(0, 10);
  return {
    type: `event_${kind}`, icon: 'fa-calendar-days',
    title: kind === 'created' ? `New event: ${row.title}`
      : kind === 'updated' ? `Event updated: ${row.title}` : `Event cancelled: ${row.title}`,
    message: `${row.category || 'Event'} on ${date}${row.event_time ? ' at ' + row.event_time : ''}${row.location ? ' — ' + row.location : ''}`,
    entityType: 'event', entityId: row.event_id,
    dedupeKey: `event-${kind}-${row.event_id}-${Date.now()}`,
    excludeUserId: actorId,
  };
}

// Self-creating: the live database gets the events table (and the newer
// end_date / end_time / category columns) without anyone running SQL by
// hand. Fire-and-forget — a failure must never crash the server (the table
// is also in db/schema.sql for fresh setups / tests, and src/migrate.js
// adds the same columns on the first API request).
(async () => {
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS events (
      event_id SERIAL PRIMARY KEY,
      title VARCHAR(200) NOT NULL,
      description TEXT,
      event_date DATE NOT NULL,
      event_time VARCHAR(10),
      location VARCHAR(200),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
    await db.query('ALTER TABLE events ADD COLUMN IF NOT EXISTS end_date DATE');
    await db.query('ALTER TABLE events ADD COLUMN IF NOT EXISTS end_time VARCHAR(10)');
    await db.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS category VARCHAR(30) DEFAULT 'Event'");
  } catch (e) { /* migrate.js / schema.sql cover this too */ }
})();

const CATEGORIES = ['Event', 'Holiday', 'Exam', 'Meeting', 'Sports', 'Other'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const p = String(s).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

// Returns { error } or { values } with only the allowed, cleaned columns.
function cleanEvent(body, { partial = false } = {}) {
  const b = body || {};
  const values = {};
  if (b.title !== undefined || !partial) {
    const title = String(b.title || '').trim();
    if (!title) return { error: 'Event title is required.' };
    if (title.length > 200) return { error: 'Event title is too long (max 200 characters).' };
    values.title = title;
  }
  if (b.event_date !== undefined || !partial) {
    if (!validDate(b.event_date)) return { error: 'A valid event date is required.' };
    values.event_date = b.event_date;
  }
  if (b.end_date !== undefined) {
    if (b.end_date === null || b.end_date === '') values.end_date = null;
    else if (!validDate(b.end_date)) return { error: 'End date is not a valid date.' };
    else values.end_date = b.end_date;
  }
  for (const f of ['event_time', 'end_time']) {
    if (b[f] !== undefined) {
      if (b[f] === null || b[f] === '') values[f] = null;
      else if (!TIME_RE.test(String(b[f]))) return { error: 'Time must be in HH:MM format.' };
      else values[f] = String(b[f]);
    }
  }
  if (b.category !== undefined) {
    const cat = String(b.category || 'Event').trim() || 'Event';
    if (!CATEGORIES.includes(cat)) return { error: `Category must be one of: ${CATEGORIES.join(', ')}.` };
    values.category = cat;
  }
  if (b.location !== undefined) values.location = String(b.location || '').trim().slice(0, 200) || null;
  if (b.description !== undefined) values.description = String(b.description || '').trim() || null;
  return { values };
}

function rangeError(v) {
  if (v.end_date && v.event_date && v.end_date < v.event_date) {
    return 'End date cannot be before the start date.';
  }
  const sameDay = !v.end_date || v.end_date === v.event_date;
  if (sameDay && v.event_time && v.end_time && v.end_time <= v.event_time) {
    return 'End time must be after the start time.';
  }
  return null;
}

const router = express.Router();
router.use(verifyToken);

// List events (any signed-in role may view). Optional ?from=YYYY-MM-DD&
// to=YYYY-MM-DD returns events overlapping that range (multi-day events
// included), which is what the month-grid calendar asks for.
router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = pageParams(req);
  const where = [];
  const params = [];
  if (req.query.from || req.query.to) {
    if ((req.query.from && !validDate(req.query.from)) || (req.query.to && !validDate(req.query.to))) {
      return fail(res, 400, 'from/to must be valid YYYY-MM-DD dates.');
    }
    if (req.query.to) { params.push(req.query.to); where.push(`event_date <= $${params.length}`); }
    if (req.query.from) { params.push(req.query.from); where.push(`COALESCE(end_date, event_date) >= $${params.length}`); }
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db.query(`SELECT COUNT(*)::int AS total FROM events ${w}`, params);
  const rows = await db.query(
    `SELECT * FROM events ${w} ORDER BY event_date ASC, event_time ASC NULLS FIRST LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  return res.json({
    success: true, data: rows.rows,
    pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit },
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM events WHERE event_id = $1', [req.params.id]);
  if (!rows[0]) return fail(res, 404, 'Event not found.');
  return ok(res, rows[0]);
}));

router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { error, values } = cleanEvent(req.body);
  if (error) return fail(res, 400, error);
  const rErr = rangeError(values);
  if (rErr) return fail(res, 400, rErr);
  const cols = Object.keys(values);
  const { rows } = await db.query(
    `INSERT INTO events (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    cols.map((c) => values[c]));
  await notifyAll(eventPayload('created', rows[0], req.user.id));
  return res.status(201).json({ success: true, message: 'Event created successfully.', data: rows[0] });
}));

router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rows: existing } = await db.query('SELECT * FROM events WHERE event_id = $1', [req.params.id]);
  if (!existing[0]) return fail(res, 404, 'Event not found.');
  const { error, values } = cleanEvent(req.body, { partial: true });
  if (error) return fail(res, 400, error);
  if (!Object.keys(values).length) return fail(res, 400, 'No changes provided.');
  const merged = { ...existing[0], ...values };
  merged.event_date = String(merged.event_date).slice(0, 10);
  if (merged.end_date) merged.end_date = String(merged.end_date).slice(0, 10);
  const rErr = rangeError(merged);
  if (rErr) return fail(res, 400, rErr);
  const cols = Object.keys(values);
  const { rows } = await db.query(
    `UPDATE events SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE event_id = $${cols.length + 1} RETURNING *`,
    [...cols.map((c) => values[c]), req.params.id]);
  await notifyAll(eventPayload('updated', rows[0], req.user.id));
  return ok(res, rows[0]);
}));

router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
  const { rows: existing } = await db.query('SELECT * FROM events WHERE event_id = $1', [req.params.id]);
  const { rowCount } = await db.query('DELETE FROM events WHERE event_id = $1', [req.params.id]);
  if (rowCount && existing[0]) await notifyAll(eventPayload('deleted', existing[0], req.user.id));
  if (!rowCount) return fail(res, 404, 'Event not found.');
  return ok(res, { message: 'Event deleted successfully.' });
}));

module.exports = router;
