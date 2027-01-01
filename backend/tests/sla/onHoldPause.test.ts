import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getRemainingBusinessMinutes,
  pauseSlaClock,
  resumeSlaClock,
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

function activeClock(
  startedAt: Date,
  targetBusinessMinutes = 120,
): SlaClockState {
  return {
    targetBusinessMinutes,
    elapsedBusinessMinutes: 0,
    activeSince: startedAt,
    pausedAt: null,
  };
}

describe('SLA clock hold behavior', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not consume business time while the ticket is on hold', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T09:00:00.000Z'));

    let clock = activeClock(new Date());
    vi.setSystemTime(new Date('2026-12-21T09:30:00.000Z'));
    clock = pauseSlaClock(clock, new Date(), calendar);

    vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));

    expect(getRemainingBusinessMinutes(clock, new Date(), calendar)).toBe(90);
  });

  it('resumes consuming business time after the ticket leaves on hold', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T09:00:00.000Z'));

    let clock = activeClock(new Date());
    vi.setSystemTime(new Date('2026-12-21T09:30:00.000Z'));
    clock = pauseSlaClock(clock, new Date(), calendar);

    vi.setSystemTime(new Date('2026-12-21T10:30:00.000Z'));
    clock = resumeSlaClock(clock, new Date());
    vi.setSystemTime(new Date('2026-12-21T11:00:00.000Z'));

    expect(getRemainingBusinessMinutes(clock, new Date(), calendar)).toBe(60);
  });

  it('handles repeated holds across a holiday without consuming held business time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T15:00:00.000Z'));

    const holidayCalendar = {
      ...calendar,
      holidays: ['2026-12-25'],
    };
    let clock = activeClock(new Date(), 180);
    vi.setSystemTime(new Date('2026-12-24T16:00:00.000Z'));
    clock = pauseSlaClock(clock, new Date(), holidayCalendar);

    vi.setSystemTime(new Date('2026-12-28T09:00:00.000Z'));
    clock = resumeSlaClock(clock, new Date());
    vi.setSystemTime(new Date('2026-12-28T10:00:00.000Z'));
    clock = pauseSlaClock(clock, new Date(), holidayCalendar);

    vi.setSystemTime(new Date('2026-12-29T09:00:00.000Z'));
    clock = resumeSlaClock(clock, new Date());
    vi.setSystemTime(new Date('2026-12-29T09:30:00.000Z'));

    expect(
      getRemainingBusinessMinutes(clock, new Date(), holidayCalendar),
    ).toBe(30);
  });
});
