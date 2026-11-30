// Database layer — Neon Postgres (Vercel Postgres) only.
// There is NO mock database, NO in-memory fallback and NO localStorage store.
// If DATABASE_URL is missing or unreachable, the server fails fast at boot
// with a clear error instead of silently serving fake data.
const { Pool } = require('pg');

if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test') {
  throw new Error(
    'DATABASE_URL is not set. Create the free Neon Postgres database in Vercel ' +
    '(Storage -> Create Database -> Neon Postgres) and set DATABASE_URL in ' +
    'Vercel Project Settings -> Environment Variables. See DEPLOY.md.'
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Neon requires SSL; the pool also works for any Postgres with a valid URL.
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : undefined,
  max: 5,
});

// Allow tests to replace the pool (pg-mem). Production always uses the real pool.
let activePool = pool;
function setPool(p) { activePool = p; }
function getPool() { return activePool; }

async function query(text, params) {
  return activePool.query(text, params);
}

async function checkConnection() {
  await activePool.query('SELECT 1');
}

module.exports = { pool, query, checkConnection, setPool, getPool };
