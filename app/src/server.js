// server.js — connects to the DB, then starts listening.
const { createApp } = require('./app');
const { pool, init } = require('./db');

const PORT = process.env.PORT || 3000;

async function main() {
  await init();
  const server = createApp(pool).listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });

  // Graceful shutdown: `docker stop` sends SIGTERM.
  // Finish open requests and close DB connections before exiting.
  process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down');
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});