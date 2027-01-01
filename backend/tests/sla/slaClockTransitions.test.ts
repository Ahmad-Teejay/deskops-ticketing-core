import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/db';
import { transitionTicket } from '../../src/services/ticketTransitionService';
import {
  getRemainingBusinessMinutes,
  type SlaClockState,
} from '../../src/services/slaClock';
import type { BusinessHoursCalendar } from '../../src/services/businessHours';

const calendar: BusinessHoursCalendar = {
  timeZone: 'UTC',
  workDays: [1, 2, 3, 4, 5],
  opensAt: '09:00',
  closesAt: '17:00',
  holidays: [],
};

let organisationId: string | undefined;
let ticketId: string | undefined;
let actorId: string | undefined;
let clockId: string | undefined;

async function changeTicket(action: 'hold' | 'resume'): Promise<void> {
  if (!ticketId || !organisationId || !actorId) {
    throw new Error('SLA transition test fixture is not initialized');
  }

  const result = await transitionTicket({
    ticketId,
    organisationId,
    action,
    actorId,
    actorRole: 'TECHNICIAN',
  });
  expect(result.kind).toBe('TRANSITIONED');
}

async function readClock(): Promise<{
  state: SlaClockState;
  pausedAt: Date | null;
}> {
  if (!clockId) {
    throw new Error('SLA clock test fixture is not initialized');
  }

  const clock = await prisma.slaClock.findUniqueOrThrow({
    where: { id: clockId },
    select: {
      targetBusinessMinutes: true,
      elapsedBusinessMinutes: true,
      activeSince: true,
      pausedAt: true,
    },
  });

  return {
    state: {
      targetBusinessMinutes: clock.targetBusinessMinutes,
      elapsedBusinessMinutes: clock.elapsedBusinessMinutes,
      activeSince: clock.activeSince,
      pausedAt: clock.pausedAt,
    },
    pausedAt: clock.pausedAt,
  };
}

describe('persisted SLA clock ticket transitions', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T09:00:00.000Z'));

    const suffix = randomUUID();
    const organisation = await prisma.organisation.create({
      data: { name: `SLA hold test ${suffix}` },
      select: { id: true },
    });
    organisationId = organisation.id;

    const actor = await prisma.user.create({
      data: {
        organisationId,
        email: `sla-hold-${suffix}@example.test`,
        passwordHash: 'test-only',
        role: 'TECHNICIAN',
        name: 'SLA hold test technician',
        skills: [],
      },
      select: { id: true },
    });
    actorId = actor.id;

    const ticket = await prisma.ticket.create({
      data: {
        organisationId,
        propertyId: 'sla-hold-property',
        unitId: 'sla-hold-unit',
        residentId: 'sla-hold-resident',
        title: 'SLA hold test',
        description: 'SLA hold test fixture',
        status: 'IN_PROGRESS',
        assigneeId: actorId,
      },
      select: { id: true },
    });
    ticketId = ticket.id;

    const clock = await prisma.slaClock.create({
      data: {
        organisationId,
        ticketId,
        type: 'FIRST_RESPONSE',
        targetBusinessMinutes: 120,
        activeSince: new Date(),
        timeZone: calendar.timeZone,
        workDays: calendar.workDays,
        opensAt: calendar.opensAt,
        closesAt: calendar.closesAt,
      },
      select: { id: true },
    });
    clockId = clock.id;
  });

  afterEach(async () => {
    if (organisationId) {
      await prisma.ticketEvent.deleteMany({ where: { organisationId } });
      await prisma.slaClock.deleteMany({ where: { organisationId } });
      await prisma.ticket.deleteMany({ where: { organisationId } });
      await prisma.user.deleteMany({ where: { organisationId } });
      await prisma.holiday.deleteMany({ where: { organisationId } });
      await prisma.organisation.deleteMany({ where: { id: organisationId } });
    }

    organisationId = undefined;
    ticketId = undefined;
    actorId = undefined;
    clockId = undefined;
    vi.useRealTimers();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('persists the paused clock without consuming business time', async () => {
    vi.setSystemTime(new Date('2026-12-21T09:30:00.000Z'));
    await changeTicket('hold');

    vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
    const clock = await readClock();

    expect(clock.state.elapsedBusinessMinutes).toBe(30);
    expect(clock.state.activeSince).toBeNull();
    expect(clock.pausedAt?.toISOString()).toBe('2026-12-21T09:30:00.000Z');
    expect(
      getRemainingBusinessMinutes(clock.state, new Date(), calendar),
    ).toBe(90);
  });

  it('persists the resumed clock and counts business time again', async () => {
    vi.setSystemTime(new Date('2026-12-21T09:30:00.000Z'));
    await changeTicket('hold');

    vi.setSystemTime(new Date('2026-12-21T10:30:00.000Z'));
    await changeTicket('resume');

    vi.setSystemTime(new Date('2026-12-21T11:00:00.000Z'));
    const clock = await readClock();

    expect(clock.state.elapsedBusinessMinutes).toBe(30);
    expect(clock.state.activeSince?.toISOString()).toBe(
      '2026-12-21T10:30:00.000Z',
    );
    expect(clock.pausedAt).toBeNull();
    expect(
      getRemainingBusinessMinutes(clock.state, new Date(), calendar),
    ).toBe(60);
  });

  it('accumulates multiple persisted hold periods', async () => {
    vi.setSystemTime(new Date('2026-12-21T09:30:00.000Z'));
    await changeTicket('hold');

    vi.setSystemTime(new Date('2026-12-21T10:30:00.000Z'));
    await changeTicket('resume');

    vi.setSystemTime(new Date('2026-12-21T11:00:00.000Z'));
    await changeTicket('hold');

    vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
    await changeTicket('resume');

    vi.setSystemTime(new Date('2026-12-21T12:30:00.000Z'));
    const clock = await readClock();

    expect(clock.state.elapsedBusinessMinutes).toBe(60);
    expect(
      getRemainingBusinessMinutes(clock.state, new Date(), calendar),
    ).toBe(30);
  });
});
