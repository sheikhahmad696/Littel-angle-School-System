// Shared helpers: standard { success, data } responses, pagination, validation.
function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}
function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
function pageParams(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}
function requireFields(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === '' || body[f] === null);
  return missing.length ? `Missing required fields: ${missing.join(', ')}` : null;
}
// Whitelist updates to named columns only — never interpolate user input as SQL.
function buildUpdate(body, allowed) {
  const sets = [];
  const values = [];
  for (const field of allowed) {
    if (body[field] !== undefined) {
      values.push(body[field]);
      sets.push(`${field} = $${values.length}`);
    }
  }
  return { sets, values };
}
module.exports = { ok, fail, asyncHandler, pageParams, requireFields, buildUpdate };
