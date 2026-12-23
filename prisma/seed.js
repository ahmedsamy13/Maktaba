import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Seed one admin user. Upsert makes it safe to run twice (no duplicates).
async function main() {
  // Change this password immediately if you seed a non-local database!
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin123!';
  await prisma.user.upsert({
    where: { email: 'smsm@admin.com' },
    update: {},
    create: {
      name: 'Admin',
      email: 'smsm@admin.com',
      role: 'admin',
      passwordHash: await bcrypt.hash(adminPassword, 12),
    },
  });
  console.log(
    'Seeded admin user: smsm@admin.com (password from SEED_ADMIN_PASSWORD or "Admin123!")',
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
