// Tests run in CI before anything is built or deployed.
// They use a FAKE database (jest.fn), so no Postgres is needed.
const request = require('supertest');
const { createApp, isValidUrl } = require('../src/app');

// Creates a fake db whose query() behaves however we tell it to
const fakeDb = (impl) => ({ query: jest.fn(impl) });

describe('isValidUrl', () => {
  test('accepts http and https', () => {
    expect(isValidUrl('https://example.com')).toBe(true);
    expect(isValidUrl('http://example.com/a?b=c')).toBe(true);
  });
  test('rejects junk and other protocols', () => {
    expect(isValidUrl('not a url')).toBe(false);
    expect(isValidUrl('ftp://example.com')).toBe(false);
    expect(isValidUrl(undefined)).toBe(false);
  });
});

describe('GET /health', () => {
  test('200 when the DB answers', async () => {
    const app = createApp(fakeDb(async () => ({ rows: [] })));
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('503 when the DB is down', async () => {
    const app = createApp(fakeDb(async () => { throw new Error('down'); }));
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
  });
});



describe('POST /shorten', () => {
  test('400 for an invalid url', async () => {
    const db = fakeDb(async () => ({ rows: [] }));
    const res = await request(createApp(db)).post('/shorten').send({ url: 'nope' });
    expect(res.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  test('201 and a code for a valid url', async () => {
    const db = fakeDb(async () => ({ rows: [] }));
    const res = await request(createApp(db))
      .post('/shorten')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(201);
    expect(res.body.code).toHaveLength(7);
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});

describe('POST /shorten when a code already exists', () => {
  const duplicate = () => Object.assign(new Error('duplicate key'), { code: '23505' });

  test('retries with a new code and succeeds', async () => {
    let calls = 0;
    const db = fakeDb(async () => {
      calls++;
      if (calls === 1) throw duplicate(); // first code is taken
      return { rows: [] };
    });
    const res = await request(createApp(db))
      .post('/shorten')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(201);
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  test('gives up after 3 attempts', async () => {
    const db = fakeDb(async () => { throw duplicate(); });
    const res = await request(createApp(db))
      .post('/shorten')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(500);
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  test('does not retry other database errors', async () => {
    const db = fakeDb(async () => { throw new Error('connection lost'); });
    const res = await request(createApp(db))
      .post('/shorten')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(500);
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});

describe('POST /shorten rate limit', () => {
  test('returns 429 after the limit is reached', async () => {
    const db = fakeDb(async () => ({ rows: [] }));
    const app = createApp(db, { shortenLimit: 2 });
    const send = () => request(app).post('/shorten').send({ url: 'https://example.com' });

    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/Too many/);
    expect(db.query).toHaveBeenCalledTimes(2); // the blocked request never reached the DB
  });
});

describe('GET /:code', () => {
  test('302 redirect when the code exists', async () => {
    const app = createApp(fakeDb(async () => ({ rows: [{ url: 'https://example.com' }] })));
    const res = await request(app).get('/abc1234');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://example.com');
  });

  test('404 when the code does not exist', async () => {
    const app = createApp(fakeDb(async () => ({ rows: [] })));
    const res = await request(app).get('/missing');
    expect(res.status).toBe(404);
  });
});