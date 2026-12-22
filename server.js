import { config, validateEnv } from './config/env.js';
import prisma from './config/prisma.js';
import app from './app.js';

// Fail fast on missing/invalid env vars (DATABASE_URL, JWT_SECRET, ...).
// Note: with ES modules all `import`s above already ran — harmless, because
// importing app.js only *builds* the Express app; it does not listen or connect.
try {
  validateEnv();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

let server;

/**
 * start — connects to PostgreSQL via Prisma, then starts listening.
 * In production a failed DB connection is fatal (the app cannot serve real
 * requests). In development we only warn, so validation work/tests can still
 * run while the local database is down.
 */
async function start() {
  try {
    await prisma.$connect();
    console.log('DB connection successful (PostgreSQL via Prisma)');
  } catch (err) {
    console.error('DB connection error:', err.message);
    if (config.env === 'production') process.exit(1);
    console.warn(
      'Continuing without a DB connection (NODE_ENV != production). DB routes will fail until PostgreSQL is reachable.',
    );
  }

  server = app.listen(config.port, () => {
    console.log(`Server running in ${config.env} mode on port ${config.port}`);
  });
}

start();

// A rejected promise nobody caught (a bug outside catchAsync): log, close
// the HTTP server so in-flight requests can finish, then exit non-zero.
process.on('unhandledRejection', (err) => {
  console.error(err.name, err.message);
  console.log('Unhandled rejection. Shutting down...');
  if (server) server.close(() => process.exit(1));
  else process.exit(1);
});

// A synchronous throw outside Express's reach: state may be corrupt,
// so exit immediately instead of trying to continue.
process.on('uncaughtException', (err) => {
  console.error(err.name, err.message);
  console.log('Uncaught exception. Shutting down...');
  process.exit(1);
});
