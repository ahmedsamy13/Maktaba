import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load .env from the project root (ES modules have no __dirname).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

// All env vars in one place, read once.
const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  // JWT expiry/algorithm are pinned in utils/authUtils (1h, HS256),
  // deliberately not configurable via env.
};
// Throws if a required var is missing. Called by server.js only (not on
// import), so tests can load app.js without a database.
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
