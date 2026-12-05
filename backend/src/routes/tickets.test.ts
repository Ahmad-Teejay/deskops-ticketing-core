import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request = require('supertest');
import bcrypt = require('bcryptjs');

import app from '../app';
import { prisma } from '../db';

const password = 'test-password-for-this-run';
const suffix = `${Date.now()}`;

let organisationAId = '';
let organisationBId = '';
let ticketBId = '';
let legalTicketId = '';
let illegalTicketId = '';
let forbiddenTicketId = '';
let residentReopenTicketId = '';
let unassignedTechnicianTicketId = '';
let userAId = '';
let emailA = '';
let emailResident = '';
let emailTechnician = '';
let residentUserId = '';

const testTicketIds: string[] = [];

async function createOrgATicket(isBlocking: boolean): Promise<string> {
  const ticket = await prisma.ticket.create({
    data: {
      organisationId: organisationAId,
      propertyId: 'property-a',
      unitId: 'unit-a',
      residentId: 'resident-a',
      title: 'Test ticket',
      description: 'Created for the blocking rule test',
      status: 'IN_PROGRESS',
      isBlocking,
    },
  });

  testTicketIds.push(ticket.id);
  return ticket.id;
}

async function loginAsOrgA(email: string = emailA): Promise<string> {
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password });

  assert.equal(login.status, 200);
  assert.equal(typeof login.body.token, 'string');

  return login.body.token as string;
}

describe('tenant ticket isolation and blocking rule', () => {
  before(async () => {
    emailA = `org-a-${suffix}@example.test`;

    const organisationA = await prisma.organisation.create({
      data: {
        name: `Test Org A ${suffix}`,
        users: {
          create: {
            email: emailA,
            passwordHash: await bcrypt.hash(password, 10),
            role: 'ADMIN',
            name: 'Org A test admin',
            skills: [],
          },
        },
      },
    });
    organisationAId = organisationA.id;

    emailResident = `resident-${suffix}@example.test`;
    const resident = await prisma.user.create({
      data: {
        organisationId: organisationAId,
        email: emailResident,
        passwordHash: await bcrypt.hash(password, 10),
        role: 'RESIDENT',
        name: 'Org A test resident',
        skills: [],
      },
    });

     residentUserId = resident.id;

    emailTechnician = `technician-${suffix}@example.test`;
    await prisma.user.create({
      data: {
        organisationId: organisationAId,
        email: emailTechnician,
        passwordHash: await bcrypt.hash(password, 10),
        role: 'TECHNICIAN',
        name: 'Org A test technician',
        skills: [],
      },
    });

    const userA = await prisma.user.findUniqueOrThrow({
      where: { email: emailA },
      select: { id: true },
    });
    userAId = userA.id;

    const organisationB = await prisma.organisation.create({
      data: { name: `Test Org B ${suffix}` },
    });
    organisationBId = organisationB.id;

    const legalTicket = await prisma.ticket.create({
      data: {
        organisationId: organisationAId,
        propertyId: 'property-a',
        unitId: 'unit-a',
        residentId: 'resident-a',
        title: 'Ticket for legal transition',
        description: 'Created for the legal transition test',
      },
    });
    legalTicketId = legalTicket.id;

    const illegalTicket = await prisma.ticket.create({
      data: {
        organisationId: organisationAId,
        propertyId: 'property-a',
        unitId: 'unit-a',
        residentId: 'resident-a',
        title: 'Ticket for illegal transition',
        description: 'Created for the illegal transition test',
      },
    });
    illegalTicketId = illegalTicket.id;

    const forbiddenTicket = await prisma.ticket.create({
      data: {
        organisationId: organisationAId,
        propertyId: 'property-a',
        unitId: 'unit-a',
        residentId: 'resident-a',
        title: 'Ticket for forbidden transition',
        description: 'Created for the role permission test',
      },
    });
    forbiddenTicketId = forbiddenTicket.id;

    const residentReopenTicket = await prisma.ticket.create({
      data: {
        organisationId: organisationAId,
        propertyId: 'property-a',
        unitId: 'unit-a',
        residentId: 'resident-a',
        title: 'Ticket for resident reopen',
        description: 'Created for the resident reopen test',
        status: 'RESOLVED',
      },
    });
    residentReopenTicketId = residentReopenTicket.id;

    const unassignedTechnicianTicket = await prisma.ticket.create({
      data: {
        organisationId: organisationAId,
        propertyId: 'property-a',
        unitId: 'unit-a',
        residentId: 'resident-a',
        title: 'Assigned status ticket without technician',
        description: 'Created for the unassigned technician test',
        status: 'ASSIGNED',
        assigneeId: null,
      },
    });
    unassignedTechnicianTicketId = unassignedTechnicianTicket.id;

    const ticketB = await prisma.ticket.create({
      data: {
        organisationId: organisationBId,
        propertyId: 'property-b',
        unitId: 'unit-b',
        residentId: 'resident-b',
        title: 'Private ticket belonging to Org B',
        description: 'Created for the tenant isolation test',
      },
    });
    ticketBId = ticketB.id;
  });

  after(async () => {
    const ticketIds = [
      ticketBId,
      legalTicketId,
      illegalTicketId,
      forbiddenTicketId,
      residentReopenTicketId,
      unassignedTechnicianTicketId,
      ...testTicketIds,
    ].filter((id) => id !== '');

    if (ticketIds.length > 0) {
      await prisma.ticketEvent.deleteMany({
        where: { ticketId: { in: ticketIds } },
      });
    }

    const organisationIds = [organisationAId, organisationBId].filter(
      (id) => id !== '',
    );

    if (organisationIds.length > 0) {
      await prisma.comment.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });

      await prisma.ticket.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });

      await prisma.user.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });

      await prisma.organisation.deleteMany({
        where: { id: { in: organisationIds } },
      });
    }

    await prisma.$disconnect();
  });

  it('returns 404 when Org A requests Org B’s ticket', async () => {
    const token = await loginAsOrgA();

    const response = await request(app)
      .get(`/api/v1/tickets/${ticketBId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 404);
    assert.deepEqual(response.body, { error: 'NOT_FOUND' });
  });

  it('updates the ticket and stores one event for a legal transition', async () => {
    const token = await loginAsOrgA();

    const response = await request(app)
      .post(`/api/v1/tickets/${legalTicketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'triage' });

    assert.equal(response.status, 200);
    assert.equal(response.body.ticket.status, 'TRIAGED');

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: legalTicketId },
    });

    assert.equal(events.length, 1);
    assert.equal(events[0]?.type, 'TRANSITION');
    assert.equal(events[0]?.fromStatus, 'NEW');
    assert.equal(events[0]?.toStatus, 'TRIAGED');
    assert.equal(events[0]?.actorId, userAId);
    assert.equal(events[0]?.actorRole, 'ADMIN');
    assert.ok(events[0]?.createdAt instanceof Date);
    assert.ok(Number.isFinite(events[0]?.createdAt.getTime()));
  });

  it('rejects an illegal transition without changing the ticket or writing an event', async () => {
    const token = await loginAsOrgA();

    const response = await request(app)
      .post(`/api/v1/tickets/${illegalTicketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'close' });

    assert.equal(response.status, 409);
    assert.deepEqual(response.body, { error: 'ILLEGAL_TRANSITION' });

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: illegalTicketId },
      select: { status: true },
    });
    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: illegalTicketId },
    });

    assert.equal(ticket.status, 'NEW');
    assert.equal(events.length, 0);
  });

  it('denies a resident an otherwise legal transition without writing to the database', async () => {
    const token = await loginAsOrgA(emailResident);

    const response = await request(app)
      .post(`/api/v1/tickets/${forbiddenTicketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'triage' });

    assert.equal(response.status, 403);
    assert.deepEqual(response.body, { error: 'FORBIDDEN' });

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: forbiddenTicketId },
      select: { status: true },
    });
    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: forbiddenTicketId },
    });

    assert.equal(ticket.status, 'NEW');
    assert.equal(events.length, 0);
  });

  it('allows a resident to reopen a resolved ticket', async () => {
    const token = await loginAsOrgA(emailResident);

    const response = await request(app)
      .post(`/api/v1/tickets/${residentReopenTicketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'reopen' });

    assert.equal(response.status, 200);
    assert.equal(response.body.ticket.status, 'ASSIGNED');

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: residentReopenTicketId },
    });

    assert.equal(events.length, 1);
    assert.equal(events[0]?.fromStatus, 'RESOLVED');
    assert.equal(events[0]?.toStatus, 'ASSIGNED');
    assert.equal(events[0]?.actorRole, 'RESIDENT');
  });

  it('denies a technician from transitioning a ticket not assigned to them', async () => {
    const token = await loginAsOrgA(emailTechnician);

    const response = await request(app)
      .post(`/api/v1/tickets/${unassignedTechnicianTicketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'start' });

    assert.equal(response.status, 403);
    assert.deepEqual(response.body, { error: 'FORBIDDEN' });

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: unassignedTechnicianTicketId },
      select: { status: true },
    });
    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: unassignedTechnicianTicketId },
    });

    assert.equal(ticket.status, 'ASSIGNED');
    assert.equal(events.length, 0);
  });

  it('rejects resolving a blocking ticket without an internal note', async () => {
    const ticketId = await createOrgATicket(true);
    const token = await loginAsOrgA();

    const response = await request(app)
      .post(`/api/v1/tickets/${ticketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'resolve' });

    assert.equal(response.status, 422);
    assert.equal(response.body.error, 'INTERNAL_NOTE_REQUIRED');
  });

  it('allows resolving a blocking ticket after an internal note is added', async () => {
    const ticketId = await createOrgATicket(true);
    const token = await loginAsOrgA();

    const comment = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        visibility: 'INTERNAL',
        body: 'Replaced and tested the projector cable.',
      });

    assert.equal(comment.status, 201);

    const response = await request(app)
      .post(`/api/v1/tickets/${ticketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'resolve' });

    assert.equal(response.status, 200);
    assert.equal(response.body.ticket.status, 'RESOLVED');
  });

  it('does not accept a public comment as the required internal note', async () => {
    const ticketId = await createOrgATicket(true);
    const token = await loginAsOrgA();

    const comment = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        visibility: 'PUBLIC',
        body: 'The projector has been fixed.',
      });

    assert.equal(comment.status, 201);

    const response = await request(app)
      .post(`/api/v1/tickets/${ticketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'resolve' });

    assert.equal(response.status, 422);
    assert.equal(response.body.error, 'INTERNAL_NOTE_REQUIRED');
  });

  it('allows resolving a non-blocking ticket without a note', async () => {
    const ticketId = await createOrgATicket(false);
    const token = await loginAsOrgA();

    const response = await request(app)
      .post(`/api/v1/tickets/${ticketId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'resolve' });

    assert.equal(response.status, 200);
    assert.equal(response.body.ticket.status, 'RESOLVED');
  });

  it('shows residents public comments only, while staff can see internal notes', async () => {
  const ticket = await prisma.ticket.create({
    data: {
      organisationId: organisationAId,
      propertyId: 'property-a',
      unitId: 'unit-a',
      residentId: residentUserId,
      title: 'Ticket for comment visibility',
      description: 'Created to check resident comment visibility',
    },
  });
  testTicketIds.push(ticket.id);

  await prisma.comment.create({
    data: {
      organisationId: organisationAId,
      ticketId: ticket.id,
      authorId: userAId,
      visibility: 'PUBLIC',
      body: 'The heater repair is complete.',
    },
  });

  await prisma.comment.create({
    data: {
      organisationId: organisationAId,
      ticketId: ticket.id,
      authorId: userAId,
      visibility: 'INTERNAL',
      body: 'Staff note: tested the replacement part.',
    },
  });

  const residentToken = await loginAsOrgA(emailResident);
  const residentResponse = await request(app)
    .get(`/api/v1/tickets/${ticket.id}/comments`)
    .set('Authorization', `Bearer ${residentToken}`);

  assert.equal(residentResponse.status, 200);
  assert.equal(residentResponse.body.length, 1);
  assert.equal(
    residentResponse.body[0].body,
    'The heater repair is complete.',
  );

  const staffToken = await loginAsOrgA();
  const staffResponse = await request(app)
    .get(`/api/v1/tickets/${ticket.id}/comments`)
    .set('Authorization', `Bearer ${staffToken}`);

  assert.equal(staffResponse.status, 200);
  assert.equal(staffResponse.body.length, 2);
});

it('returns 404 when a resident requests another resident’s ticket comments', async () => {
  const ticket = await prisma.ticket.create({
    data: {
      organisationId: organisationAId,
      propertyId: 'property-a',
      unitId: 'unit-a',
      residentId: 'another-resident-id',
      title: 'Another resident’s ticket',
      description: 'Created to check resident ticket access',
    },
  });
  testTicketIds.push(ticket.id);

  const residentToken = await loginAsOrgA(emailResident);
  const response = await request(app)
    .get(`/api/v1/tickets/${ticket.id}/comments`)
    .set('Authorization', `Bearer ${residentToken}`);

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, { error: 'NOT_FOUND' });
});
});