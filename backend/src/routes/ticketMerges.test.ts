import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request = require('supertest');
import bcrypt = require('bcryptjs');

import app from '../app';
import { prisma } from '../db';
import { mergeTickets } from '../services/ticketMergeService';

const password = 'merge-test-password';
const suffix = `${Date.now()}`;

let organisationAId = '';
let organisationBId = '';
let adminId = '';
let adminEmail = '';
let dispatcherEmail = '';
let technicianEmail = '';
let residentEmail = '';
let watcherEmail = '';

const testTicketIds: string[] = [];

async function createTicket(
  organisationId: string,
  options: {
    status?: 'NEW' | 'TRIAGED' | 'ASSIGNED' | 'IN_PROGRESS' | 'ON_HOLD' | 'RESOLVED' | 'CLOSED';
    isBlocking?: boolean;
    mergedIntoId?: string | null;
  } = {},
): Promise<string> {
  const ticket = await prisma.ticket.create({
    data: {
      organisationId,
      propertyId: 'merge-test-property',
      unitId: 'merge-test-unit',
      residentId: 'merge-test-resident',
      title: 'Ticket merge test',
      description: 'Created for ticket merge tests',
      status: options.status ?? 'NEW',
      isBlocking: options.isBlocking ?? false,
      mergedIntoId: options.mergedIntoId ?? null,
    },
  });

  testTicketIds.push(ticket.id);
  return ticket.id;
}

async function login(email: string): Promise<string> {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password });

  assert.equal(response.status, 200);
  assert.equal(typeof response.body.token, 'string');

  return response.body.token as string;
}

async function mergeAs(
  email: string,
  duplicateId: string,
  originalId: string,
  idempotencyKey?: string,
) {
  const token = await login(email);
  let mergeRequest = request(app)
    .post(`/api/v1/tickets/${duplicateId}/merge`)
    .set('Authorization', `Bearer ${token}`);

  if (idempotencyKey !== undefined) {
    mergeRequest = mergeRequest.set('Idempotency-Key', idempotencyKey);
  }

  return mergeRequest.send({ originalId });
}

describe('ticket merge API', () => {
  before(async () => {
    adminEmail = `merge-admin-${suffix}@example.test`;
    dispatcherEmail = `merge-dispatcher-${suffix}@example.test`;
    technicianEmail = `merge-technician-${suffix}@example.test`;
    residentEmail = `merge-resident-${suffix}@example.test`;
    watcherEmail = `merge-watcher-${suffix}@example.test`;

    const organisationA = await prisma.organisation.create({
      data: {
        name: `Merge Test Org A ${suffix}`,
        users: {
          create: {
            email: adminEmail,
            passwordHash: await bcrypt.hash(password, 10),
            role: 'ADMIN',
            name: 'Merge test admin',
            skills: [],
          },
        },
      },
    });
    organisationAId = organisationA.id;

    await prisma.user.createMany({
      data: [
        {
          organisationId: organisationAId,
          email: dispatcherEmail,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'DISPATCHER',
          name: 'Merge test dispatcher',
          skills: [],
        },
        {
          organisationId: organisationAId,
          email: technicianEmail,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'TECHNICIAN',
          name: 'Merge test technician',
          skills: [],
        },
        {
          organisationId: organisationAId,
          email: residentEmail,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'RESIDENT',
          name: 'Merge test resident',
          skills: [],
        },
        {
          organisationId: organisationAId,
          email: watcherEmail,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'RESIDENT',
          name: 'Merge test watcher',
          skills: [],
        },
      ],
    });

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: adminEmail },
      select: { id: true },
    });
    adminId = admin.id;

    const organisationB = await prisma.organisation.create({
      data: { name: `Merge Test Org B ${suffix}` },
    });
    organisationBId = organisationB.id;
  });

  after(async () => {
    const organisationIds = [organisationAId, organisationBId].filter(
      (id) => id !== '',
    );

    if (organisationIds.length > 0) {
      await prisma.ticketEvent.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });
      await prisma.ticketMergeIdempotency.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });
      await prisma.comment.deleteMany({
        where: { organisationId: { in: organisationIds } },
      });
      await prisma.watcher.deleteMany({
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

  it('moves duplicate comments to the original and leaves none on the duplicate', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);
    const originalComment = await prisma.comment.create({
      data: {
        organisationId: organisationAId,
        ticketId: originalId,
        authorId: adminId,
        visibility: 'PUBLIC',
        body: 'Original comment',
      },
    });
    const duplicateComments = await Promise.all([
      prisma.comment.create({
        data: {
          organisationId: organisationAId,
          ticketId: duplicateId,
          authorId: adminId,
          visibility: 'PUBLIC',
          body: 'Public duplicate comment',
        },
      }),
      prisma.comment.create({
        data: {
          organisationId: organisationAId,
          ticketId: duplicateId,
          authorId: adminId,
          visibility: 'INTERNAL',
          body: 'Internal duplicate note',
        },
      }),
    ]);

    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 200);

    const originalComments = await prisma.comment.findMany({
      where: { organisationId: organisationAId, ticketId: originalId },
      select: { id: true },
    });
    const duplicateCommentsAfter = await prisma.comment.findMany({
      where: { organisationId: organisationAId, ticketId: duplicateId },
    });
    const originalCommentIds = new Set(originalComments.map(({ id }) => id));

    assert.ok(originalCommentIds.has(originalComment.id));
    for (const comment of duplicateComments) {
      assert.ok(originalCommentIds.has(comment.id));
    }
    assert.equal(duplicateCommentsAfter.length, 0);
  });

  it('moves watchers to the original without duplicate subscriptions', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);
    const [admin, watcher] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { email: adminEmail },
        select: { id: true },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: watcherEmail },
        select: { id: true },
      }),
    ]);

    await prisma.watcher.createMany({
      data: [
        { organisationId: organisationAId, ticketId: originalId, userId: admin.id },
        { organisationId: organisationAId, ticketId: duplicateId, userId: admin.id },
        { organisationId: organisationAId, ticketId: duplicateId, userId: watcher.id },
      ],
    });

    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 200);

    const originalWatchers = await prisma.watcher.findMany({
      where: { organisationId: organisationAId, ticketId: originalId },
      select: { userId: true },
    });
    const duplicateWatchers = await prisma.watcher.findMany({
      where: { organisationId: organisationAId, ticketId: duplicateId },
    });

    assert.deepEqual(
      new Set(originalWatchers.map(({ userId }) => userId)),
      new Set([admin.id, watcher.id]),
    );
    assert.equal(originalWatchers.length, 2);
    assert.equal(duplicateWatchers.length, 0);
  });

  it('closes the duplicate, links it to the original, and records MERGED_INTO', async () => {
    const duplicateId = await createTicket(organisationAId, {
      status: 'IN_PROGRESS',
    });
    const originalId = await createTicket(organisationAId);

    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 200);

    const duplicate = await prisma.ticket.findUniqueOrThrow({
      where: { id: duplicateId },
      select: { status: true, mergedIntoId: true, version: true },
    });
    const event = await prisma.ticketEvent.findFirstOrThrow({
      where: {
        organisationId: organisationAId,
        ticketId: duplicateId,
        type: 'MERGED_INTO',
      },
    });

    assert.equal(duplicate.status, 'CLOSED');
    assert.equal(duplicate.mergedIntoId, originalId);
    assert.equal(duplicate.version, 1);
    assert.equal(event.fromStatus, 'IN_PROGRESS');
    assert.equal(event.toStatus, 'CLOSED');
    assert.deepEqual(event.payload, { originalId });
  });

  it('inherits a blocking flag and records why it changed', async () => {
    const duplicateId = await createTicket(organisationAId, {
      isBlocking: true,
    });
    const originalId = await createTicket(organisationAId);

    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 200);

    const original = await prisma.ticket.findUniqueOrThrow({
      where: { id: originalId },
      select: { isBlocking: true },
    });
    const event = await prisma.ticketEvent.findFirstOrThrow({
      where: {
        organisationId: organisationAId,
        ticketId: originalId,
        type: 'BLOCKING_FLAG_CHANGED',
      },
    });

    assert.equal(original.isBlocking, true);
    assert.equal(event.fromStatus, event.toStatus);
    assert.deepEqual(event.payload, { reason: 'merge' });
  });

  it('returns 404 when either ticket belongs to another organisation', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationBId);

    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 404);
    assert.deepEqual(response.body, { error: 'NOT_FOUND' });

    const duplicate = await prisma.ticket.findUniqueOrThrow({
      where: { id: duplicateId },
      select: { status: true, mergedIntoId: true },
    });
    assert.equal(duplicate.status, 'NEW');
    assert.equal(duplicate.mergedIntoId, null);
  });

  it('forbids technicians from merging tickets', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);

    const response = await mergeAs(
      technicianEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 403);
    assert.deepEqual(response.body, { error: 'FORBIDDEN' });
  });

  it('forbids residents from merging tickets', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);

    const response = await mergeAs(
      residentEmail,
      duplicateId,
      originalId,
    );

    assert.equal(response.status, 403);
    assert.deepEqual(response.body, { error: 'FORBIDDEN' });
  });

  it('rejects self-merge with CANNOT_MERGE_SELF', async () => {
    const duplicateId = await createTicket(organisationAId);
    const response = await mergeAs(
      dispatcherEmail,
      duplicateId,
      duplicateId,
    );

    assert.equal(response.status, 409);
    assert.deepEqual(response.body, { error: 'CANNOT_MERGE_SELF' });
  });

  it('rejects merging when either ticket is already merged', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);
    const alreadyMergedId = await createTicket(organisationAId, {
      mergedIntoId: originalId,
    });
    const alreadyMergedTicket = await prisma.ticket.findUniqueOrThrow({
      where: { id: alreadyMergedId },
      select: { mergedIntoId: true },
    });
    assert.equal(alreadyMergedTicket.mergedIntoId, originalId);

    const mergedDuplicate = await mergeAs(
      dispatcherEmail,
      alreadyMergedId,
      duplicateId,
    );
    const anotherDuplicateId = await createTicket(organisationAId);
    const mergedOriginal = await mergeAs(
      dispatcherEmail,
      anotherDuplicateId,
      alreadyMergedId,
    );

    assert.equal(mergedDuplicate.status, 409);
    assert.deepEqual(mergedDuplicate.body, { error: 'ALREADY_MERGED' });
    assert.equal(mergedOriginal.status, 409);
    assert.deepEqual(mergedOriginal.body, { error: 'ALREADY_MERGED' });
  });

  it('refuses to reopen a merged duplicate', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);
    const mergeResponse = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
    );
    const token = await login(dispatcherEmail);

    assert.equal(mergeResponse.status, 200);

    const reopenResponse = await request(app)
      .post(`/api/v1/tickets/${duplicateId}/transitions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'reopen' });

    assert.equal(reopenResponse.status, 409);
    assert.deepEqual(reopenResponse.body, {
      error: 'MERGED_TICKET_CANNOT_BE_REOPENED',
    });
  });

  it('replays a merge with the same idempotency key and rejects key reuse', async () => {
    const duplicateId = await createTicket(organisationAId);
    const originalId = await createTicket(organisationAId);
    const otherDuplicateId = await createTicket(organisationAId);
    const idempotencyKey = `merge-${suffix}`;

    const first = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
      idempotencyKey,
    );
    const retry = await mergeAs(
      dispatcherEmail,
      duplicateId,
      originalId,
      idempotencyKey,
    );
    const keyReuse = await mergeAs(
      dispatcherEmail,
      otherDuplicateId,
      originalId,
      idempotencyKey,
    );

    assert.equal(first.status, 200);
    assert.deepEqual(retry.body, first.body);
    assert.equal(keyReuse.status, 409);
    assert.deepEqual(keyReuse.body, { error: 'IDEMPOTENCY_KEY_REUSED' });

    const events = await prisma.ticketEvent.findMany({
      where: { organisationId: organisationAId, ticketId: duplicateId },
    });
    assert.equal(events.length, 1);
  });

  it('rolls back all merge changes if writing the audit event fails', async () => {
    const duplicateId = await createTicket(organisationAId, {
      isBlocking: true,
    });
    const originalId = await createTicket(organisationAId);
    const comment = await prisma.comment.create({
      data: {
        organisationId: organisationAId,
        ticketId: duplicateId,
        authorId: adminId,
        visibility: 'INTERNAL',
        body: 'Must remain on the duplicate after rollback',
      },
    });
    const watcher = await prisma.user.findUniqueOrThrow({
      where: { email: watcherEmail },
      select: { id: true },
    });
    await prisma.watcher.create({
      data: {
        organisationId: organisationAId,
        ticketId: duplicateId,
        userId: watcher.id,
      },
    });

    await assert.rejects(
      mergeTickets({
        actor: {
          userId: 'missing-user-id',
          organisationId: organisationAId,
          role: 'DISPATCHER',
        },
        duplicateId,
        originalId,
        idempotencyKey: `atomic-${suffix}`,
      }),
    );

    const [duplicate, original, commentAfter, duplicateWatchers, events, keys] =
      await Promise.all([
        prisma.ticket.findUniqueOrThrow({
          where: { id: duplicateId },
          select: { status: true, mergedIntoId: true },
        }),
        prisma.ticket.findUniqueOrThrow({
          where: { id: originalId },
          select: { isBlocking: true },
        }),
        prisma.comment.findUniqueOrThrow({
          where: { id: comment.id },
          select: { ticketId: true },
        }),
        prisma.watcher.findMany({
          where: { organisationId: organisationAId, ticketId: duplicateId },
        }),
        prisma.ticketEvent.findMany({
          where: { organisationId: organisationAId, ticketId: { in: [duplicateId, originalId] } },
        }),
        prisma.ticketMergeIdempotency.findMany({
          where: {
            organisationId: organisationAId,
            key: `atomic-${suffix}`,
          },
        }),
      ]);

    assert.equal(duplicate.status, 'NEW');
    assert.equal(duplicate.mergedIntoId, null);
    assert.equal(original.isBlocking, false);
    assert.equal(commentAfter.ticketId, duplicateId);
    assert.equal(duplicateWatchers.length, 1);
    assert.equal(events.length, 0);
    assert.equal(keys.length, 0);
  });
});
