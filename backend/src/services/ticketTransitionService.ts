import type {
  Role,
  TicketEventType,
  TicketStatus,
} from '../generated/prisma/enums';
import { prisma } from '../db';
import { canRolePerformAction, getNextState } from './ticketTransitions';
import type { BusinessHoursCalendar } from './businessHours';
import { pauseSlaClock, resumeSlaClock } from './slaClock';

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
        propertyId: true,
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

    const transitionAt = new Date();
    const updatedTicket = await transaction.ticket.update({
      where: { id: ticket.id },
      data:
        input.action === 'resolve'
          ? {
              status: toStatus,
              resolvedAt: transitionAt,
              version: { increment: 1 },
            }
          : { status: toStatus },
      select: {
        id: true,
        organisationId: true,
        status: true,
      },
    });

    if (input.action === 'hold' || input.action === 'resume') {
      const clocks = await transaction.slaClock.findMany({
        where: {
          organisationId: ticket.organisationId,
          ticketId: ticket.id,
        },
        select: {
          id: true,
          targetBusinessMinutes: true,
          elapsedBusinessMinutes: true,
          activeSince: true,
          pausedAt: true,
          timeZone: true,
          workDays: true,
          opensAt: true,
          closesAt: true,
        },
      });

      const holidayDates =
        input.action === 'hold'
          ? (
              await transaction.holiday.findMany({
                where: {
                  organisationId: ticket.organisationId,
                  propertyId: ticket.propertyId,
                },
                select: { date: true },
              })
            ).map((holiday) => holiday.date.toISOString().slice(0, 10))
          : [];

      for (const clock of clocks) {
        if (input.action === 'hold') {
          if (clock.activeSince === null || clock.pausedAt !== null) {
            continue;
          }

          const calendar: BusinessHoursCalendar = {
            timeZone: clock.timeZone,
            workDays: clock.workDays,
            opensAt: clock.opensAt,
            closesAt: clock.closesAt,
            holidays: holidayDates,
          };
          const paused = pauseSlaClock(
            {
              targetBusinessMinutes: clock.targetBusinessMinutes,
              elapsedBusinessMinutes: clock.elapsedBusinessMinutes,
              activeSince: clock.activeSince,
              pausedAt: clock.pausedAt,
            },
            transitionAt,
            calendar,
          );

          await transaction.slaClock.update({
            where: { id: clock.id },
            data: {
              elapsedBusinessMinutes: paused.elapsedBusinessMinutes,
              activeSince: null,
              pausedAt: transitionAt,
              scheduleVersion: { increment: 1 },
            },
          });
        } else {
          if (clock.pausedAt === null || clock.activeSince !== null) {
            continue;
          }

          const resumed = resumeSlaClock(
            {
              targetBusinessMinutes: clock.targetBusinessMinutes,
              elapsedBusinessMinutes: clock.elapsedBusinessMinutes,
              activeSince: clock.activeSince,
              pausedAt: clock.pausedAt,
            },
            transitionAt,
          );

          await transaction.slaClock.update({
            where: { id: clock.id },
            data: {
              activeSince: resumed.activeSince,
              pausedAt: null,
              scheduleVersion: { increment: 1 },
            },
          });
        }
      }
    }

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
