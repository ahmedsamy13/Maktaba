import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// In ES modules there is no __dirname (that was CommonJS). Rebuild it from
// import.meta.url — the URL of *this* file — so we can locate the project root.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Single place that loads env. Defaults to .env in the project root
// (the original Natours project used a custom ./config.env file).
dotenv.config({ path: path.join(__dirname, '..', '.env') });

/**
 * config — every environment variable this app reads, parsed ONCE with sane
 * defaults, so the rest of the code never touches process.env directly.
 * Values are read after dotenv loads .env above.
 */
const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  // JWT expiry/algorithm are pinned in utils/authUtils (1h, HS256) per
  // AGENTS §5 — deliberately not configurable via env.
};

/**
 * validateEnv — fails fast at startup if required variables are missing/invalid.
 *
 * Called by server.js only (NOT on import), so tests can load app.js without a
 * database. Better to crash immediately with a clear message than to start
 * and fail on the first request.
 *
 * @throws {Error} listing every missing/invalid variable.
 */
const validateEnv = () => {
  const missing = [];
  if (!config.databaseUrl) missing.push('DATABASE_URL');
  if (!config.jwtSecret) missing.push('JWT_SECRET');
  if (config.jwtSecret && config.jwtSecret.length < 32)
    missing.push('JWT_SECRET (must be at least 32 characters)');

  if (missing.length) {
    throw new Error(
      `Missing/invalid environment variables: ${missing.join(
        ', ',
      )}. Create a .env file (see README) and fill it in.`,
    );
  }
  if (!['development', 'production', 'test'].includes(config.env)) {
    throw new Error(
      `Invalid NODE_ENV "${config.env}" (expected development|production|test)`,
    );
  }
};

export { config, validateEnv };
