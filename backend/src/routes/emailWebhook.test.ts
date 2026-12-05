import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request = require('supertest');

import app from '../app';
import { prisma } from '../db';

const webhookSecret = 'test-webhook-secret';
const suffix = Date.now().toString();

let organisationId = '';

describe('inbound email webhook', () => {
  before(async () => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = webhookSecret;

    const organisation = await prisma.organisation.create({
      data: { name: `Email test organisation ${suffix}` },
    });

    organisationId = organisation.id;
  });

  after(async () => {
    if (organisationId) {
      await prisma.ticketEvent.deleteMany({
        where: { organisationId },
      });
      await prisma.comment.deleteMany({
        where: { organisationId },
      });
      await prisma.ticket.deleteMany({
        where: { organisationId },
      });
      await prisma.organisation.deleteMany({
        where: { id: organisationId },
      });
    }

    delete process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
    await prisma.$disconnect();
  });

  it('creates a ticket and returns a reply token for a new email', async () => {
    const response = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .set('x-webhook-secret', webhookSecret)
      .send({
        from: 'guest@example.test',
        subject: `Broken projector ${suffix}`,
        text: 'The conference room projector will not turn on.',
        context: {
          organisationId,
          propertyId: 'property-a',
          unitId: 'unit-a',
          residentId: 'resident-a',
        },
      });

    assert.equal(response.status, 201);
    assert.equal(response.body.action, 'created');
    assert.equal(typeof response.body.ticketId, 'string');
    assert.equal(typeof response.body.replyToken, 'string');

    const ticket = await prisma.ticket.findUnique({
      where: { id: response.body.ticketId },
    });

    assert.ok(ticket);
    assert.equal(ticket.organisationId, organisationId);
    assert.equal(ticket.title, `Broken projector ${suffix}`);
    assert.equal(
      ticket.description,
      'The conference room projector will not turn on.',
    );
    assert.equal(ticket.emailReplyToken, response.body.replyToken);
  });

    it('adds an email with the reply token to the existing ticket', async () => {
    const ticketSubject = `Projector thread ${suffix}`;
    const context = {
      organisationId,
      propertyId: 'property-a',
      unitId: 'unit-a',
      residentId: 'resident-a',
    };

    const created = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .set('x-webhook-secret', webhookSecret)
      .send({
        from: 'guest@example.test',
        subject: ticketSubject,
        text: 'The projector will not turn on.',
        context,
      });

    assert.equal(created.status, 201);

    const reply = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .set('x-webhook-secret', webhookSecret)
      .send({
        from: 'guest@example.test',
        subject: `Re: ${ticketSubject} [DeskOps-Reply:${created.body.replyToken}]`,
        text: 'I tried again; it is still broken.',
        context,
      });

    assert.equal(reply.status, 201);
    assert.equal(reply.body.action, 'replied');
    assert.equal(reply.body.ticketId, created.body.ticketId);

    const comment = await prisma.comment.findUnique({
      where: { id: reply.body.commentId },
    });

    assert.ok(comment);
    assert.equal(comment.ticketId, created.body.ticketId);
    assert.equal(comment.visibility, 'PUBLIC');

    const matchingTickets = await prisma.ticket.count({
      where: { organisationId, title: ticketSubject },
    });

    assert.equal(matchingTickets, 1);
  });
});