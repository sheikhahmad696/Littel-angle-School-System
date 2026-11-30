// One-time first-admin seed.
// Reads ADMIN_EMAIL and ADMIN_PASSWORD from the environment ONLY, bcrypt-hashes
// the password, and creates exactly one admin user. Run once, then remove the
// ADMIN_PASSWORD variable from Vercel.
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed-admin
// If an admin with that email already exists, nothing is changed.
require('dotenv').config();
const db = require('../src/db');
const { hashPassword } = require('../src/auth');

(async () => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required.');
    process.exit(1);
  }
  const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    console.log('An admin with that email already exists. Nothing changed.');
    process.exit(0);
  }
  const hashed = await hashPassword(password);
  const username = email.split('@')[0];
  const { rows } = await db.query(
    `INSERT INTO users (username, email, password, role, name, ref_id, must_change_password)
     VALUES ($1,$2,$3,'admin','Administrator','ADM001', TRUE) RETURNING id, username, email, role`,
    [username, email, hashed]
  );
  console.log('Admin created:', rows[0].email, '(role: admin). The admin must change their password on first sign-in.');
  console.log('Now remove ADMIN_PASSWORD from your environment variables.');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
