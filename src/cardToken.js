// Signed student ID-card QR payloads.
//
// Payload format:  LAS1.<student_id>.<roll_no>.<signature>
//   e.g.           LAS1.ST027.LA-0001.9f2c…(32 hex chars)
// The signature is HMAC-SHA256 over "LAS1.<student_id>.<roll_no>" keyed with
// JWT_SECRET (the same server secret that signs login tokens), truncated to
// 32 hex characters (128 bits) so the QR stays small and scans fast.
// The secret itself never leaves the server; a photocopied/edited QR with a
// wrong signature is rejected by POST /api/attendance/scan.
const crypto = require('crypto');

const PREFIX = 'LAS1';
const SIG_HEX_LEN = 32;

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET is not set.');
  return s;
}

function sign(studentId, rollNo) {
  const base = `${PREFIX}.${studentId}.${rollNo}`;
  const sig = crypto.createHmac('sha256', secret()).update(base).digest('hex').slice(0, SIG_HEX_LEN);
  return `${base}.${sig}`;
}

// Returns { student_id, roll_no } when the payload is well-formed AND the
// signature matches; otherwise null. Never throws on bad input.
function verify(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.trim().split('.');
  if (parts.length < 4 || parts[0] !== PREFIX) return null;
  const sig = parts[parts.length - 1];
  const studentId = parts[1];
  const rollNo = parts.slice(2, -1).join('.');
  if (!studentId || !rollNo || !/^[0-9a-f]+$/i.test(sig)) return null;
  let expected;
  try {
    expected = sign(studentId, rollNo).split('.').pop();
  } catch (e) {
    return null;
  }
  const a = Buffer.from(sig.toLowerCase());
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { student_id: studentId, roll_no: rollNo };
}

function isCardPayload(payload) {
  return typeof payload === 'string' && payload.trim().startsWith(PREFIX + '.');
}

module.exports = { sign, verify, isCardPayload, PREFIX };
