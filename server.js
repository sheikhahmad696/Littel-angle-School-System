// Local development server. Fails fast if DATABASE_URL is missing/unreachable.
require('dotenv').config();
const { createApp } = require('./src/app');
const db = require('./src/db');

const PORT = process.env.PORT || 5000;

(async () => {
  try {
    await db.checkConnection();
    console.log('Postgres connected.');
  } catch (e) {
    console.error('FATAL: cannot connect to Postgres. Set DATABASE_URL (see DEPLOY.md).');
    console.error(e.message);
    process.exit(1);
  }
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`\nThe Little Angel School System — running at http://localhost:${PORT}`);
    console.log(`  Health:  http://localhost:${PORT}/api/health`);
    console.log(`  Login:   http://localhost:${PORT}/login\n`);
  });
})();
