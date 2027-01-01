import {
  calculateBusinessMinutesBetween,
  type BusinessHoursCalendar,
} from './businessHours';

export interface SlaClockState {
  targetBusinessMinutes: number;
  elapsedBusinessMinutes: number;
  activeSince: Date | null;
  pausedAt: Date | null;
}

function validateClock(clock: SlaClockState): void {
  if (
    !Number.isSafeInteger(clock.targetBusinessMinutes) ||
    clock.targetBusinessMinutes < 0
  ) {
    throw new RangeError(
      'targetBusinessMinutes must be a non-negative safe integer',
    );
  }
  if (
    !Number.isFinite(clock.elapsedBusinessMinutes) ||
    clock.elapsedBusinessMinutes < 0
  ) {
    throw new RangeError(
      'elapsedBusinessMinutes must be a non-negative finite number',
    );
  }
  if (clock.activeSince && !Number.isFinite(clock.activeSince.getTime())) {
    throw new RangeError('activeSince must be a valid date');
  }
  if (clock.pausedAt && !Number.isFinite(clock.pausedAt.getTime())) {
    throw new RangeError('pausedAt must be a valid date');
  }
}

export function pauseSlaClock(
  clock: SlaClockState,
  pausedAt: Date,
  calendar: BusinessHoursCalendar,
): SlaClockState {
  validateClock(clock);
  if (!Number.isFinite(pausedAt.getTime())) {
    throw new RangeError('pausedAt must be a valid date');
  }
  if (clock.activeSince === null || clock.pausedAt !== null) {
    throw new RangeError('Only an active SLA clock can be paused');
  }
  if (pausedAt.getTime() < clock.activeSince.getTime()) {
    throw new RangeError('pausedAt cannot be earlier than activeSince');
  }

  return {
    ...clock,
    elapsedBusinessMinutes:
      clock.elapsedBusinessMinutes +
      calculateBusinessMinutesBetween(clock.activeSince, pausedAt, calendar),
    activeSince: null,
    pausedAt,
  };
}

export function resumeSlaClock(
  clock: SlaClockState,
  resumedAt: Date,
): SlaClockState {
  validateClock(clock);
  if (!Number.isFinite(resumedAt.getTime())) {
    throw new RangeError('resumedAt must be a valid date');
  }
  if (clock.pausedAt === null || clock.activeSince !== null) {
    throw new RangeError('Only a paused SLA clock can be resumed');
  }
  if (resumedAt.getTime() < clock.pausedAt.getTime()) {
    throw new RangeError('resumedAt cannot be earlier than pausedAt');
  }

  return {
    ...clock,
    activeSince: resumedAt,
    pausedAt: null,
  };
}

export function getRemainingBusinessMinutes(
  clock: SlaClockState,
  now: Date,
  calendar: BusinessHoursCalendar,
): number {
  validateClock(clock);
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError('now must be a valid date');
  }

  const activeMinutes =
    clock.activeSince === null
      ? 0
      : calculateBusinessMinutesBetween(clock.activeSince, now, calendar);

  return Math.max(
    0,
    clock.targetBusinessMinutes -
      clock.elapsedBusinessMinutes -
      activeMinutes,
  );
}
