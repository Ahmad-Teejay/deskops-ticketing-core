import type {
  Role,
  TicketEventType,
  TicketStatus,
} from '../generated/prisma/enums';
import { prisma } from '../db';
import { canRolePerformAction, getNextState } from './ticketTransitions';

type TransitionTicketInput = {
  ticketId: string;
  organisationId: string;
  action: string;
  actorId: string;
  actorRole: Role;
};

export type TransitionTicketResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'ILLEGAL_TRANSITION' }
  | { kind: 'FORBIDDEN' }
  | { kind: 'MERGED_TICKET_CANNOT_BE_REOPENED' }
  | { kind: 'INTERNAL_NOTE_REQUIRED' }
  | {
      kind: 'TRANSITIONED';
      ticket: {
        id: string;
        organisationId: string;
        status: TicketStatus;
      };
      event: {
        id: string;
        organisationId: string;
        ticketId: string;
        type: TicketEventType;
        fromStatus: TicketStatus;
        toStatus: TicketStatus;
        actorId: string;
        actorRole: Role;
        payload: unknown;
        createdAt: Date;
      };
    };

export function transitionTicket(
  input: TransitionTicketInput,
): Promise<TransitionTicketResult> {
  return prisma.$transaction(async (transaction) => {
    const ticket = await transaction.ticket.findFirst({
      where: {
        id: input.ticketId,
        organisationId: input.organisationId,
      },
      select: {
        id: true,
        organisationId: true,
        status: true,
        assigneeId: true,
        isBlocking: true,
        mergedIntoId: true,
      },
    });

    if (!ticket) {
      return { kind: 'NOT_FOUND' };
    }

    if (input.action === 'reopen' && ticket.mergedIntoId !== null) {
      return { kind: 'MERGED_TICKET_CANNOT_BE_REOPENED' };
    }

    const toStatus = getNextState(ticket.status, input.action);

    if (!toStatus) {
      return { kind: 'ILLEGAL_TRANSITION' };
    }

    if (!canRolePerformAction(input.actorRole, input.action)) {
      return { kind: 'FORBIDDEN' };
    }

    if (
      input.actorRole === 'TECHNICIAN' &&
      ticket.assigneeId !== input.actorId
    ) {
      return { kind: 'FORBIDDEN' };
    }

    if (input.action === 'resolve' && ticket.isBlocking) {
      const internalNote = await transaction.comment.findFirst({
        where: {
          ticketId: ticket.id,
          organisationId: ticket.organisationId,
          visibility: 'INTERNAL',
          body: { not: '' },
        },
        select: { id: true },
      });

      if (!internalNote) {
        return { kind: 'INTERNAL_NOTE_REQUIRED' };
      }
    }

    const updatedTicket = await transaction.ticket.update({
      where: { id: ticket.id },
      data:
        input.action === 'resolve'
          ? {
              status: toStatus,
              resolvedAt: new Date(),
              version: { increment: 1 },
            }
          : { status: toStatus },
      select: {
        id: true,
        organisationId: true,
        status: true,
      },
    });

    const event = await transaction.ticketEvent.create({
      data: {
        organisationId: ticket.organisationId,
        ticketId: ticket.id,
        type: 'TRANSITION',
        fromStatus: ticket.status,
        toStatus,
        actorId: input.actorId,
        actorRole: input.actorRole,
      },
    });

    return { kind: 'TRANSITIONED', ticket: updatedTicket, event };
  });
}
