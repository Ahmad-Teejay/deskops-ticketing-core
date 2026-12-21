import { afterEach, describe, expect, it, vi } from 'vitest';

describe('business-hours SLA deadlines', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('skips Saturday and Sunday when calculating a deadline', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T16:00:00.000Z')); // Friday, 4 p.m.

    const { calculateBusinessDeadline } =
      await import('../../src/services/businessHours');

    const deadline = calculateBusinessDeadline({
      startAt: new Date(),
      targetMinutes: 120,
      calendar: {
        timeZone: 'UTC',
        workDays: [1, 2, 3, 4, 5],
        opensAt: '09:00',
        closesAt: '17:00',
        holidays: [],
      },
    });

    expect(deadline.toISOString()).toBe('2026-12-21T10:00:00.000Z');
  });

  it('skips a holiday and the weekend when calculating a deadline', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T16:00:00.000Z')); // Thursday, 4 p.m.

    const { calculateBusinessDeadline } =
      await import('../../src/services/businessHours');

    const deadline = calculateBusinessDeadline({
      startAt: new Date(),
      targetMinutes: 120,
      calendar: {
        timeZone: 'UTC',
        workDays: [1, 2, 3, 4, 5],
        opensAt: '09:00',
        closesAt: '17:00',
        holidays: ['2026-12-25'],
      },
    });

    expect(deadline.toISOString()).toBe('2026-12-28T10:00:00.000Z');
  });
});