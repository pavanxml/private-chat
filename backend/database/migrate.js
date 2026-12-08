const pool = require('../src/config/db');
const initializeDatabase = require('./initialize');

async function migrate() {
  try {
    console.log('Connecting to database and running schema...');
    await initializeDatabase(pool);
    console.log('✅ Schema migration completed successfully!');
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

migrate();
