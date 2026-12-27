// Generic CRUD router factory for simple tables (classes, subjects, exams,
// payroll, academic year). Keeps responses standard {success, data}.
const express = require('express');
const db = require('./db');
const { checkRole } = require('./auth');
const { ok, fail, asyncHandler, pageParams, buildUpdate } = require('./utils');

function crud({ table, idCol, allowed, searchCols = [], orderBy = 'created_at DESC', insertCols, scopeWhere }) {
  const router = express.Router();
  router.get('/', asyncHandler(async (req, res) => {
    const { page, limit, offset } = pageParams(req);
    const where = [];
    const params = [];
    if (scopeWhere) {
      const frag = await scopeWhere(req, params);
      if (frag) where.push(frag);
    }
    if (req.query.search && searchCols.length) {
      params.push(`%${req.query.search}%`);
      where.push(`(${searchCols.map((c) => `${c} ILIKE $${params.length}`).join(' OR ')})`);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await db.query(`SELECT COUNT(*)::int AS total FROM ${table} ${w}`, params);
    const rows = await db.query(`SELECT * FROM ${table} ${w} ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
    return res.json({ success: true, data: rows.rows, pagination: { currentPage: page, totalPages: Math.ceil(total.rows[0].total / limit), totalItems: total.rows[0].total, itemsPerPage: limit } });
  }));
  router.get('/:id', asyncHandler(async (req, res) => {
    const params = [req.params.id];
    let scope = '';
    if (scopeWhere) {
      const frag = await scopeWhere(req, params);
      if (frag) scope = ` AND ${frag}`;
    }
    const { rows } = await db.query(`SELECT * FROM ${table} WHERE ${idCol} = $1${scope}`, params);
    if (!rows[0]) return fail(res, 404, 'Record not found.');
    return ok(res, rows[0]);
  }));
  router.post('/', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
    const cols = (insertCols || allowed).filter((c) => req.body[c] !== undefined);
    if (!cols.length) return fail(res, 400, 'No data provided.');
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
    const values = cols.map((c) => req.body[c]);
    const { rows } = await db.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders}) RETURNING *`, values);
    return res.status(201).json({ success: true, message: 'Created successfully.', data: rows[0] });
  }));
  router.put('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
    const { sets, values } = buildUpdate(req.body || {}, allowed);
    if (!sets.length) return fail(res, 400, 'No changes provided.');
    values.push(req.params.id);
    const { rowCount } = await db.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${idCol} = $${values.length}`, values);
    if (!rowCount) return fail(res, 404, 'Record not found.');
    return ok(res, { message: 'Updated successfully.' });
  }));
  router.delete('/:id', checkRole('admin', 'coordinator'), asyncHandler(async (req, res) => {
    const { rowCount } = await db.query(`DELETE FROM ${table} WHERE ${idCol} = $1`, [req.params.id]);
    if (!rowCount) return fail(res, 404, 'Record not found.');
    return ok(res, { message: 'Deleted successfully.' });
  }));
  return router;
}
module.exports = { crud };
