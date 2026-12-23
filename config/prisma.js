import { PrismaClient } from '@prisma/client';

// One shared Prisma client. Stored on globalThis so nodemon reloads
// do not create a new client (and leak DB connections) on every restart.
const prisma =
  globalThis.__prisma ||
  new PrismaClient({
    // Log only warnings/errors (dev: also surface them while debugging queries' side effects)
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalThis.__prisma = prisma;

export default prisma;
