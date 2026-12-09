const {Pool} = require ('pg');
const pool = new Pool({connectionString: process.env.DATABASE_URL});

async function init(retries = 10, delayMs = 2000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS links (
          code       VARCHAR(16) PRIMARY KEY,
          url        TEXT        NOT NULL,
          clicks     INTEGER     NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      console.log('Database ready');
      return;
    } catch (err) {
      console.log(`DB not ready (attempt ${attempt}/${retries}): ${err.message}`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error('Could not connect to the database');
}

module.exports = { pool, init };
