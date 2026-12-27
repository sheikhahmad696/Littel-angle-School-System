// Header-bell notifications: a signed-in user sees only their own rows,
// newest first, with an unread count, mark-one-read and mark-all-read.
const express = require('express');
const db = require('../db');
const { verifyToken } = require('../auth');
const { ok, fail, asyncHandler } = require('../utils');

const router = express.Router();
router.use(verifyToken);

router.get('/', asyncHandler(async (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const unreadOnly = req.query.unread === '1' || req.query.unread === 'true';
  const { rows } = await db.query(
    `SELECT notification_id, type, title, message, url, icon,
            entity_type, entity_id, is_read, created_at
       FROM notifications
      WHERE user_id = $1 ${unreadOnly ? 'AND is_read = FALSE' : ''}
      ORDER BY created_at DESC, notification_id DESC
      LIMIT $2`,
    [req.user.id, limit]);
  const { rows: counts } = await db.query(
    'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [req.user.id]);
  return ok(res, { notifications: rows, unread_count: counts[0].unread });
}));

router.get('/unread-count', asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [req.user.id]);
  return ok(res, { unread_count: rows[0].unread });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE notifications SET is_read = TRUE, read_at = NOW()
      WHERE notification_id = $1 AND user_id = $2
      RETURNING notification_id, is_read`,
    [req.params.id, req.user.id]);
  if (!rows[0]) return fail(res, 404, 'Notification not found.');
  return ok(res, rows[0]);
}));

async function readAll(req, res) {
  const { rowCount } = await db.query(
    'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE user_id = $1 AND is_read = FALSE',
    [req.user.id]);
  return ok(res, { marked_read: rowCount, unread_count: 0 });
}
router.post('/read-all', asyncHandler(readAll));
router.patch('/read-all', asyncHandler(readAll));

module.exports = router;
