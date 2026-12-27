import bcrypt = require('bcryptjs');
import { prisma } from './db';

const sampleHolidays = [
  { date: new Date('2027-01-01T00:00:00.000Z'), name: 'SAMPLE - New Year holiday' },
  { date: new Date('2027-12-25T00:00:00.000Z'), name: 'SAMPLE - Winter holiday' },
];

async function main(): Promise<void> {
  const organisationName = process.env.SEED_ORG_NAME;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!organisationName || !email || !password) {
    throw new Error('Set the seed values in backend/.env first');
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  let organisationId = existingUser?.organisationId;
  if (!existingUser) {
    const passwordHash = await bcrypt.hash(password, 12);

    const organisation = await prisma.organisation.create({
      data: {
        name: organisationName,
        users: {
          create: {
            email,
            passwordHash,
            role: 'ADMIN',
            name: 'Development Admin',
            skills: [],
          },
        },
      },
      select: { id: true },
    });
    organisationId = organisation.id;

    console.log(`Created development user: ${email}`);
  } else {
    console.log('Seed user already exists; reusing the existing organisation.');
  }

  if (!organisationId) {
    throw new Error('Could not determine the seed organisation');
  }

  for (const holiday of sampleHolidays) {
    await prisma.holiday.upsert({
      where: {
        organisationId_propertyId_date: {
          organisationId,
          propertyId: 'SAMPLE',
          date: holiday.date,
        },
      },
      update: { name: holiday.name },
      create: {
        organisationId,
        propertyId: 'SAMPLE',
        date: holiday.date,
        name: holiday.name,
      },
    });
  }

  console.log(`Ensured ${sampleHolidays.length} SAMPLE holidays exist.`);
}

main()
  .catch((error: unknown) => {
    console.error('Could not create development user:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });