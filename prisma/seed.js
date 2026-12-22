import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * main — seeds the database with one admin user.
 * Idempotent: uses upsert (update-by-email or create), so running the seed
 * twice does not create duplicates or crash — safe for `npm run db:seed`.
 * Run after migrating:  npm run db:migrate && npm run db:seed
 */
async function main() {
  // Change this password immediately if you seed a non-local database!
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin123!';
  await prisma.user.upsert({
    where: { email: 'admin@example.com' },
    update: {},
    create: {
      name: 'Template Admin',
      email: 'admin@example.com',
      role: 'admin',
      passwordHash: await bcrypt.hash(adminPassword, 12),
    },
  });
  console.log(
    'Seeded admin user: admin@example.com (password from SEED_ADMIN_PASSWORD or "Admin123!")',
  );
}

// Run main(), report-and-exit(1) on failure, and always close the DB pool —
// always closing it so the process never hangs on an open Prisma connection.
main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
