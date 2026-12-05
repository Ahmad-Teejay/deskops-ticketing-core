import type { Role, TicketStatus } from '../generated/prisma/enums';
import { prisma } from '../db';
import { canRoleMergeTickets } from './ticketTransitions';

export type MergeActor = {
  userId: string;
  organisationId: string;
  role: Role;
};

type MergeTicketsInput = {
  actor: MergeActor;
  duplicateId: string;
  originalId: string;
  idempotencyKey: string | null;
};

export type MergeTicketsResult =
  | { kind: 'CANNOT_MERGE_SELF' }
  | { kind: 'NOT_FOUND' }
  | { kind: 'FORBIDDEN' }
  | { kind: 'ALREADY_MERGED' }
  | { kind: 'IDEMPOTENCY_KEY_REUSED' }
  | {
      kind: 'MERGED';
      duplicateId: string;
      originalId: string;
      duplicateStatus: TicketStatus;
    };

// Merging is a separately audited action, not a ticket state-machine transition.
export function mergeTickets(
  input: MergeTicketsInput,
): Promise<MergeTicketsResult> {
  return prisma.$transaction(async (transaction) => {
    if (input.duplicateId === input.originalId) {
      return { kind: 'CANNOT_MERGE_SELF' };
    }

    if (input.idempotencyKey) {
      const lockValue = `${input.actor.organisationId}:${input.actor.userId}:${input.idempotencyKey}`;

      await transaction.$queryRaw`
        SELECT 1 AS "locked"
        FROM pg_advisory_xact_lock(hashtextextended(${lockValue}, 0))
      `;

      const previousMerge =
        await transaction.ticketMergeIdempotency.findUnique({
          where: {
            organisationId_actorId_key: {
              organisationId: input.actor.organisationId,
              actorId: input.actor.userId,
              key: input.idempotencyKey,
            },
          },
        });

      if (previousMerge) {
        if (
          previousMerge.duplicateId !== input.duplicateId ||
          previousMerge.originalId !== input.originalId
        ) {
          return { kind: 'IDEMPOTENCY_KEY_REUSED' };
        }

        return {
          kind: 'MERGED',
          duplicateId: previousMerge.duplicateId,
          originalId: previousMerge.originalId,
          duplicateStatus: 'CLOSED',
        };
      }
    }

    const firstId =
      input.duplicateId < input.originalId
        ? input.duplicateId
        : input.originalId;
    const secondId =
      input.duplicateId < input.originalId
        ? input.originalId
        : input.duplicateId;

    await transaction.$queryRaw`
      SELECT "id"
      FROM "Ticket"
      WHERE "organisationId" = ${input.actor.organisationId}
        AND "id" IN (${firstId}, ${secondId})
      ORDER BY "id"
      FOR UPDATE
    `;

    const tickets = await transaction.ticket.findMany({
      where: {
        organisationId: input.actor.organisationId,
        id: { in: [input.duplicateId, input.originalId] },
      },
      select: {
        id: true,
        organisationId: true,
        status: true,
        isBlocking: true,
        mergedIntoId: true,
      },
    });

    const duplicate = tickets.find(
      (ticket) => ticket.id === input.duplicateId,
    );
    const original = tickets.find((ticket) => ticket.id === input.originalId);

    if (!duplicate || !original) {
      return { kind: 'NOT_FOUND' };
    }

    if (!canRoleMergeTickets(input.actor.role)) {
      return { kind: 'FORBIDDEN' };
    }

    if (duplicate.mergedIntoId !== null || original.mergedIntoId !== null) {
      return { kind: 'ALREADY_MERGED' };
    }

    await transaction.comment.updateMany({
      where: {
        organisationId: input.actor.organisationId,
        ticketId: duplicate.id,
      },
      data: { ticketId: original.id },
    });

    const duplicateWatchers = await transaction.watcher.findMany({
      where: {
        organisationId: input.actor.organisationId,
        ticketId: duplicate.id,
      },
      select: { userId: true },
    });

    if (duplicateWatchers.length > 0) {
      await transaction.watcher.createMany({
        data: duplicateWatchers.map((watcher) => ({
          organisationId: input.actor.organisationId,
          ticketId: original.id,
          userId: watcher.userId,
        })),
        skipDuplicates: true,
      });

      await transaction.watcher.deleteMany({
        where: {
          organisationId: input.actor.organisationId,
          ticketId: duplicate.id,
        },
      });
    }

    const inheritsBlocking = duplicate.isBlocking && !original.isBlocking;

    if (inheritsBlocking) {
      await transaction.ticket.update({
        where: {
          id: original.id,
          organisationId: input.actor.organisationId,
        },
        data: {
          isBlocking: true,
          version: { increment: 1 },
        },
      });

      await transaction.ticketEvent.create({
        data: {
          organisationId: input.actor.organisationId,
          ticketId: original.id,
          type: 'BLOCKING_FLAG_CHANGED',
          fromStatus: original.status,
          toStatus: original.status,
          actorId: input.actor.userId,
          actorRole: input.actor.role,
          payload: { reason: 'merge' },
        },
      });
    }

    await transaction.ticket.update({
      where: {
        id: duplicate.id,
        organisationId: input.actor.organisationId,
      },
      data: {
        status: 'CLOSED',
        mergedIntoId: original.id,
        version: { increment: 1 },
      },
    });

    await transaction.ticketEvent.create({
      data: {
        organisationId: input.actor.organisationId,
        ticketId: duplicate.id,
        type: 'MERGED_INTO',
        fromStatus: duplicate.status,
        toStatus: 'CLOSED',
        actorId: input.actor.userId,
        actorRole: input.actor.role,
        payload: { originalId: original.id },
      },
    });

    if (input.idempotencyKey) {
      await transaction.ticketMergeIdempotency.create({
        data: {
          organisationId: input.actor.organisationId,
          actorId: input.actor.userId,
          key: input.idempotencyKey,
          duplicateId: duplicate.id,
          originalId: original.id,
        },
      });
    }

    return {
      kind: 'MERGED',
      duplicateId: duplicate.id,
      originalId: original.id,
      duplicateStatus: 'CLOSED',
    };
  });
}
