// Create the schema in the Postgres database named by DATABASE_URL.
//   npm run setup-db
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('../src/db');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await db.query(sql);
  console.log('Schema created. The database is intentionally empty — no demo data was seeded.');
  console.log('Next: run `npm run seed-admin` once with ADMIN_EMAIL / ADMIN_PASSWORD set.');
  process.exit(0);
})().catch((e) => { console.error('setup-db failed:', e.message); process.exit(1); });
