// app.js — defines the HTTP routes.
// The database is passed IN as a parameter (dependency injection),
// so tests can pass a fake database instead of real Postgres.
const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');

const UNIQUE_VIOLATION = '23505'; // Postgres error code for a duplicate key
const MAX_CODE_ATTEMPTS = 3;

function generateCode() {
  return crypto.randomBytes(6).toString('base64url').slice(0, 7);
}

function isValidUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function createApp(db, options = {}) {
  const app = express();
  app.use(express.json());

  // Rate limit for creating links: each IP can create at most
  // `shortenLimit` links per minute. Extra requests get 429.
  // Stops one client from filling the database or spamming links.
  const shortenLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: options.shortenLimit ?? 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many links created, please try again in a minute' },
  });

    // Health check — used by the Docker HEALTHCHECK and CI.
  app.get('/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (err) {
      res.status(503).json({ status: 'db_unreachable' });
    }
  });

  // Create a short link: POST /shorten  {"url": "https://example.com"}
  app.post('/shorten', shortenLimiter, async (req, res) => {
    const { url } = req.body || {};
    if (!isValidUrl(url)) {
      return res.status(400).json({ error: 'Provide a valid http(s) url' });
    }

    // A random code can (rarely) match one that already exists. The
    // PRIMARY KEY rejects the duplicate with Postgres error 23505,
    // so we try again with a new code, up to 3 times.
    for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
      const code = generateCode();
      try {
        await db.query('INSERT INTO links (code, url) VALUES ($1, $2)', [code, url]);
        return res.status(201).json({
          code,
          shortUrl: `${req.protocol}://${req.get('host')}/${code}`,
        });
      } catch (err) {
        if (err.code !== UNIQUE_VIOLATION) throw err; // a real error -> 500
      }
    }
    res.status(500).json({ error: 'Could not create a unique code, please try again' });
  });

  // Stats: GET /stats/abc1234
  app.get('/stats/:code', async (req, res) => {
    const { rows } = await db.query(
      'SELECT code, url, clicks, created_at FROM links WHERE code = $1',
      [req.params.code]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  });

  // Redirect: GET /abc1234 -> 302 to the original URL, and count the click
  app.get('/:code', async (req, res) => {
    const { rows } = await db.query(
      'UPDATE links SET clicks = clicks + 1 WHERE code = $1 RETURNING url',
      [req.params.code]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.redirect(302, rows[0].url);
  });

  // Catch unexpected errors -> JSON 500 instead of crashing
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp, isValidUrl };