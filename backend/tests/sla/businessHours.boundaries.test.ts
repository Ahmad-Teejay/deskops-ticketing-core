import { describe, expect, it } from 'vitest';
import { calculateBusinessDeadline } from '../../src/services/businessHours';

const utcCalendar = {
  timeZone: 'UTC',
  workDays: [1, 2, 3, 4, 5],
  opensAt: '09:00',
  closesAt: '17:00',
  holidays: [],
};

describe('business-hours calendar boundaries', () => {
  it('starts counting at opening time for tickets raised before opening', () => {
    const deadline = calculateBusinessDeadline({
      startAt: new Date('2026-12-21T13:30:00.000Z'),
      targetMinutes: 60,
      calendar: {
        ...utcCalendar,
        timeZone: 'America/New_York',
      },
    });

    expect(deadline.toISOString()).toBe('2026-12-21T15:00:00.000Z');
  });

  it('continues at the next opening for tickets raised after closing', () => {
    const deadline = calculateBusinessDeadline({
      startAt: new Date('2026-12-21T18:00:00.000Z'),
      targetMinutes: 60,
      calendar: utcCalendar,
    });

    expect(deadline.toISOString()).toBe('2026-12-22T10:00:00.000Z');
  });

  it('continues on Monday for tickets raised on the weekend', () => {
    const deadline = calculateBusinessDeadline({
      startAt: new Date('2026-12-19T11:00:00.000Z'),
      targetMinutes: 60,
      calendar: utcCalendar,
    });

    expect(deadline.toISOString()).toBe('2026-12-21T10:00:00.000Z');
  });

  it('uses the post-DST opening time after the spring-forward weekend', () => {
    const deadline = calculateBusinessDeadline({
      startAt: new Date('2026-03-06T21:00:00.000Z'),
      targetMinutes: 120,
      calendar: {
        ...utcCalendar,
        timeZone: 'America/New_York',
      },
    });

    expect(deadline.toISOString()).toBe('2026-03-09T14:00:00.000Z');
  });

  it('counts the repeated hour during a fall-back business day', () => {
    const deadline = calculateBusinessDeadline({
      startAt: new Date('2026-11-01T04:30:00.000Z'),
      targetMinutes: 120,
      calendar: {
        ...utcCalendar,
        timeZone: 'America/New_York',
        workDays: [0],
        opensAt: '00:30',
        closesAt: '02:30',
      },
    });

    expect(deadline.toISOString()).toBe('2026-11-01T06:30:00.000Z');
  });
});
