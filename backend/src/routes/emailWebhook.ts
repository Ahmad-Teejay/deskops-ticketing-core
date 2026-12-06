import { randomBytes } from 'node:crypto';
import express = require('express');
import { z } from 'zod';
import { prisma } from '../db';
import { notifyTicketChanged } from '../realtime';

const router = express.Router();

const inboundEmailSchema = z.object({
  from: z.string().email(),
  subject: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1),
  context: z.object({
    organisationId: z.string().min(1),
    propertyId: z.string().min(1),
    unitId: z.string().min(1),
    residentId: z.string().min(1),
  }),
});

router.post('/api/v1/webhooks/inbound-email', async (req, res) => {
  const secret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET;

  if (!secret) {
    res.status(500).json({ error: 'Email webhook is not configured' });
    return;
  }

  if (req.get('x-webhook-secret') !== secret) {
    res.status(401).json({ error: 'Invalid webhook secret' });
    return;
  }

  const parsed = inboundEmailSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email payload' });
    return;
  }

  const { from, subject, text, context } = parsed.data;
  const hasReplyMarker = subject.includes('[DeskOps-Reply:');
  const replyMatch = subject.match(/\[DeskOps-Reply:\s*([^\]]+)\]/i);

  if (hasReplyMarker) {
    const replyToken = replyMatch?.[1]?.trim();

    if (!replyToken) {
      res.status(400).json({ error: 'Invalid reply token in subject' });
      return;
    }

    const ticket = await prisma.ticket.findUnique({
      where: { emailReplyToken: replyToken },
    });

    if (
      !ticket ||
      ticket.organisationId !== context.organisationId ||
      ticket.residentId !== context.residentId
    ) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const comment = await prisma.comment.create({
      data: {
        organisationId: ticket.organisationId,
        ticketId: ticket.id,
        authorId: ticket.residentId,
        visibility: 'PUBLIC',
        body: text,
      },
    });

    notifyTicketChanged(ticket.organisationId, ticket.id);

    res.status(201).json({
      action: 'replied',
      ticketId: ticket.id,
      commentId: comment.id,
    });
    return;
  }

  const organisation = await prisma.organisation.findUnique({
    where: { id: context.organisationId },
    select: { id: true },
  });

  if (!organisation) {
    res.status(404).json({ error: 'ORGANISATION_NOT_FOUND' });
    return;
  }

  const replyToken = randomBytes(24).toString('hex');

  const ticket = await prisma.ticket.create({
    data: {
      organisationId: organisation.id,
      propertyId: context.propertyId,
      unitId: context.unitId,
      residentId: context.residentId,
      title: subject,
      description: text,
      emailReplyToken: replyToken,
      customFields: { source: 'email', from },
    },
  });

  notifyTicketChanged(ticket.organisationId, ticket.id);

  res.status(201).json({
    action: 'created',
    ticketId: ticket.id,
    replyToken,
  });
});

export default router;