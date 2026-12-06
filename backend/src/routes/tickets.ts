import express = require('express');
import { z } from 'zod';
import { prisma } from '../db';
import {
  requireAuth,
  requireTenant,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { Role } from '../generated/prisma/enums';
import { mergeTickets } from '../services/ticketMergeService';
import { transitionTicket } from '../services/ticketTransitionService';
import { notifyTicketChanged } from '../realtime';

const router = express.Router();
const transitionBodySchema = z.object({
  action: z.string(),
});
const mergeBodySchema = z.object({
  originalId: z.string().uuid(),
});
const idempotencyKeySchema = z.string().trim().min(1).max(255);

router.get(
  '/api/v1/tickets/:id',
  requireAuth,
  requireTenant,
  async (req, res) => {
    const organisationId = res.locals.organisationId as string;
    const ticketId = req.params.id;

    if (typeof ticketId !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId },
    });

    if (!ticket) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    res.status(200).json(ticket);
  },
);

router.get(
  '/api/v1/tickets/:id/comments',
  requireAuth,
  requireTenant,
  async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth;
    const organisationId = res.locals.organisationId as string;
    const ticketId = req.params.id;

    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (typeof ticketId !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId },
      select: {
        id: true,
        residentId: true,
      },
    });

    // Residents may only view comments on their own tickets.
    if (!ticket || (auth.role === 'RESIDENT' && ticket.residentId !== auth.userId)) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const comments = await prisma.comment.findMany({
      where: {
        ticketId,
        organisationId,
        ...(auth.role === 'RESIDENT' ? { visibility: 'PUBLIC' } : {}),
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        ticketId: true,
        authorId: true,
        visibility: true,
        body: true,
        createdAt: true,
      },
    });

    res.status(200).json(comments);
  },
);

router.post(
  '/api/v1/tickets/:id/comments',
  requireAuth,
  requireTenant,
  async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth;
    const organisationId = res.locals.organisationId as string;
    const ticketId = req.params.id;
    const visibility = req.body?.visibility;
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (typeof ticketId !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    if (visibility !== 'INTERNAL' && visibility !== 'PUBLIC') {
      res.status(400).json({ error: 'Invalid comment visibility' });
      return;
    }

    if (!body) {
      res.status(400).json({ error: 'Comment text is required' });
      return;
    }

    if (visibility === 'INTERNAL' && auth.role === 'RESIDENT') {
      res.status(403).json({ error: 'Residents cannot add internal notes' });
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId },
    });

    if (!ticket) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const comment = await prisma.comment.create({
      data: {
        organisationId,
        ticketId,
        authorId: auth.userId,
        visibility,
        body,
      },
    });

    notifyTicketChanged(ticket.organisationId, ticket.id);

    res.status(201).json(comment);
  },
);

router.post(
  '/api/v1/tickets/:id/transitions',
  requireAuth,
  requireTenant,
  async (req, res) => {
    const ticketId = req.params.id;

    if (typeof ticketId !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const parsedBody = transitionBodySchema.safeParse(req.body);

    if (!parsedBody.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR' });
      return;
    }

    const auth = (req as AuthenticatedRequest).auth!;
    const actorRole = Object.values(Role).find((role) => role === auth.role);

    if (!actorRole) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }

    const result = await transitionTicket({
      ticketId,
      organisationId: res.locals.organisationId as string,
      action: parsedBody.data.action,
      actorId: auth.userId,
      actorRole,
    });

    if (result.kind === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    if (result.kind === 'ILLEGAL_TRANSITION') {
      res.status(409).json({ error: 'ILLEGAL_TRANSITION' });
      return;
    }

    if (result.kind === 'MERGED_TICKET_CANNOT_BE_REOPENED') {
      res.status(409).json({ error: 'MERGED_TICKET_CANNOT_BE_REOPENED' });
      return;
    }

    if (result.kind === 'FORBIDDEN') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }

    if (result.kind === 'INTERNAL_NOTE_REQUIRED') {
      res.status(422).json({
        error: 'INTERNAL_NOTE_REQUIRED',
        message:
          'A blocking ticket needs a staff internal note before it can be resolved',
      });
      return;
    }

    res.status(200).json(result);
  },
);

router.post(
  '/api/v1/tickets/:id/merge',
  requireAuth,
  requireTenant,
  async (req, res) => {
    const ticketId = req.params.id;

    if (typeof ticketId !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    const parsedBody = mergeBodySchema.safeParse(req.body);

    if (!parsedBody.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR' });
      return;
    }

    const rawIdempotencyKey = req.get('Idempotency-Key');
    let idempotencyKey: string | null = null;

    if (rawIdempotencyKey !== undefined) {
      const parsedKey = idempotencyKeySchema.safeParse(rawIdempotencyKey);

      if (!parsedKey.success) {
        res.status(400).json({ error: 'INVALID_IDEMPOTENCY_KEY' });
        return;
      }

      idempotencyKey = parsedKey.data;
    }

    const auth = (req as AuthenticatedRequest).auth!;
    const actorRole = Object.values(Role).find((role) => role === auth.role);

    if (!actorRole) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }

    const result = await mergeTickets({
      actor: {
        userId: auth.userId,
        organisationId: res.locals.organisationId as string,
        role: actorRole,
      },
      duplicateId: ticketId,
      originalId: parsedBody.data.originalId,
      idempotencyKey,
    });

    if (result.kind === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }

    if (result.kind === 'FORBIDDEN') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }

    if (result.kind === 'CANNOT_MERGE_SELF') {
      res.status(409).json({ error: 'CANNOT_MERGE_SELF' });
      return;
    }

    if (result.kind === 'ALREADY_MERGED') {
      res.status(409).json({ error: 'ALREADY_MERGED' });
      return;
    }

    if (result.kind === 'IDEMPOTENCY_KEY_REUSED') {
      res.status(409).json({ error: 'IDEMPOTENCY_KEY_REUSED' });
      return;
    }

    res.status(200).json(result);
  },
);

export default router;
