// Idempotent, additive schema migration run once per server process
// (first API request after boot / cold start). The project has no migration
// runner — db/schema.sql is applied by `npm run setup-db` — so new columns
// are added here with ADD COLUMN IF NOT EXISTS, which is safe to run on
// every deploy and never touches existing rows. The same columns are also
// declared in db/schema.sql for fresh installs.
const db = require('./db');

const STATEMENTS = [
  // Student photo (JPEG data URL, resized client-side) + academic session
  // shown on the ID card, e.g. '2026-2027'.
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS photo TEXT',
  'ALTER TABLE students ADD COLUMN IF NOT EXISTS session VARCHAR(20)',
  // Auto roll numbers (LA-0001, LA-0002, …) must be unique school-wide.
  // Existing hand-typed roll numbers are untouched by this partial index.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_students_la_roll_unique
     ON students (roll_no) WHERE roll_no LIKE 'LA-%'`,
];

let migrationPromise = null;

function ensureSchema() {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      for (const sql of STATEMENTS) {
        try {
          await db.query(sql);
        } catch (e) {
          // A failed index (e.g. pre-existing duplicate LA rolls) must not
          // take the whole API down; column failures will surface as a
          // clear error on the student routes that need them.
          console.error('Schema migration step failed:', e.message);
        }
      }
    })();
  }
  return migrationPromise;
}

module.exports = { ensureSchema };
