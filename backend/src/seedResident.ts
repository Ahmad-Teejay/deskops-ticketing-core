import dotenv = require('dotenv');
import bcrypt = require('bcryptjs');
import { prisma } from './db';

dotenv.config();

async function main(): Promise<void> {
  const organisationName = process.env.SEED_ORG_NAME;
  const email = process.env.SEED_RESIDENT_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_RESIDENT_PASSWORD;

  if (!organisationName || !email || !password) {
    throw new Error(
      'Set SEED_ORG_NAME, SEED_RESIDENT_EMAIL, and SEED_RESIDENT_PASSWORD in backend/.env',
    );
  }

  const organisation = await prisma.organisation.findFirst({
    where: { name: organisationName },
    select: { id: true },
  });

  if (!organisation) {
    throw new Error('Development organisation not found. Check SEED_ORG_NAME.');
  }

  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (existingUser) {
    if (
      existingUser.organisationId !== organisation.id ||
      existingUser.role !== 'RESIDENT'
    ) {
      throw new Error('That email already belongs to a different account.');
    }

    console.log(`Resident already exists: ${email}`);
    console.log(`User ID: ${existingUser.id}`);
    return;
  }

  const resident = await prisma.user.create({
    data: {
      organisationId: organisation.id,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'RESIDENT',
      name: 'Development Resident',
      skills: [],
    },
  });

  console.log(`Created resident: ${email}`);
  console.log(`User ID: ${resident.id}`);
}

main()
  .catch((error: unknown) => {
    console.error('Could not create development resident:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });