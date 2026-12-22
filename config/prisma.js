import { PrismaClient } from '@prisma/client';

/**
 * prisma — the single shared PrismaClient instance for the whole app.
 *
 * Why a singleton stored on globalThis? In development, nodemon reloads modules
 * on every file change; without this, each reload would create a new client and
 * leak database connections until Postgres refuses new ones. In production a
 * plain module-scope instance is enough (the module loads once).
 */
const prisma =
  globalThis.__prisma ||
  new PrismaClient({
    // Log only warnings/errors (dev: also surface them while debugging queries' side effects)
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalThis.__prisma = prisma;

export default prisma;
