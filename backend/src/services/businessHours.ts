export interface BusinessHoursCalendar {
  timeZone: string;
  workDays: number[];
  opensAt: string;
  closesAt: string;
  holidays: string[];
}

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const minuteInMilliseconds = 60_000;

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }

  return formatter;
}

function getLocalDateTime(date: Date, timeZone: string): LocalDateTime {
  const parts: Record<string, string> = {};
  for (const part of getFormatter(timeZone).formatToParts(date)) {
    parts[part.type] = part.value;
  }
  const readPart = (name: string): number => {
    const value = parts[name];
    if (value === undefined) {
      throw new RangeError(`Could not read ${name} in time zone ${timeZone}`);
    }
    return Number(value);
  };

  return {
    year: readPart('year'),
    month: readPart('month'),
    day: readPart('day'),
    hour: readPart('hour'),
    minute: readPart('minute'),
    second: readPart('second'),
  };
}

function utcTimestamp(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

function dateKey({ year, month, day }: CalendarDate): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const candidate = new Date(utcTimestamp(year, month, day));
  const normalized = {
    year: candidate.getUTCFullYear(),
    month: candidate.getUTCMonth() + 1,
    day: candidate.getUTCDate(),
  };

  return dateKey(normalized) === value;
}

function parseTime(value: string, field: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    throw new RangeError(`${field} must use the HH:mm 24-hour format`);
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

function getCalendarSettings(calendar: BusinessHoursCalendar): {
  opensAt: number;
  closesAt: number;
  workDays: Set<number>;
  holidays: Set<string>;
} {
  if (calendar.workDays.length === 0) {
    throw new RangeError('calendar.workDays must contain at least one day');
  }
  if (calendar.workDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new RangeError('calendar.workDays must contain weekdays from 0 to 6');
  }

  const opensAt = parseTime(calendar.opensAt, 'opensAt');
  const closesAt = parseTime(calendar.closesAt, 'closesAt');
  if (opensAt >= closesAt) {
    throw new RangeError('opensAt must be earlier than closesAt');
  }

  getFormatter(calendar.timeZone);
  const holidays = new Set(calendar.holidays);
  for (const holiday of holidays) {
    if (!isValidDateKey(holiday)) {
      throw new RangeError(`Invalid holiday date: ${holiday}`);
    }
  }

  return {
    opensAt,
    closesAt,
    workDays: new Set(calendar.workDays),
    holidays,
  };
}

function addCalendarDay(date: CalendarDate): CalendarDate {
  const next = new Date(utcTimestamp(date.year, date.month, date.day + 1));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

function matchesLocalMinute(
  dateTime: LocalDateTime,
  date: CalendarDate,
  minuteOfDay: number,
): boolean {
  return (
    dateTime.year === date.year &&
    dateTime.month === date.month &&
    dateTime.day === date.day &&
    dateTime.hour * 60 + dateTime.minute === minuteOfDay &&
    dateTime.second === 0
  );
}

function zonedMinuteToTimestamp(
  date: CalendarDate,
  minuteOfDay: number,
  timeZone: string,
  preferLatest: boolean,
): number {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const wallTimestamp = utcTimestamp(
    date.year,
    date.month,
    date.day,
    hour,
    minute,
  );
  const offsets = new Set<number>();

  for (let hours = -48; hours <= 48; hours += 6) {
    const sample = wallTimestamp + hours * 60 * minuteInMilliseconds;
    const local = getLocalDateTime(new Date(sample), timeZone);
    offsets.add(
      utcTimestamp(
        local.year,
        local.month,
        local.day,
        local.hour,
        local.minute,
        local.second,
      ) - sample,
    );
  }

  const matches = [...offsets]
    .map((offset) => wallTimestamp - offset)
    .filter((timestamp) =>
      matchesLocalMinute(
        getLocalDateTime(new Date(timestamp), timeZone),
        date,
        minuteOfDay,
      ),
    )
    .sort((left, right) => left - right);

  if (matches.length > 0) {
    return preferLatest ? matches[matches.length - 1]! : matches[0]!;
  }

  const approximateTimestamps = [...offsets].map(
    (offset) => wallTimestamp - offset,
  );
  const searchStart = Math.min(...approximateTimestamps) - 3 * 60 * minuteInMilliseconds;
  const searchEnd = Math.max(...approximateTimestamps) + 3 * 60 * minuteInMilliseconds;
  let nextValid: { timestamp: number; minuteOfDay: number } | undefined;
  for (
    let timestamp = searchStart;
    timestamp <= searchEnd;
    timestamp += minuteInMilliseconds
  ) {
    const local = getLocalDateTime(new Date(timestamp), timeZone);
    if (
      local.year !== date.year ||
      local.month !== date.month ||
      local.day !== date.day
    ) {
      continue;
    }

    const localMinute = local.hour * 60 + local.minute;
    if (
      localMinute >= minuteOfDay &&
      (!nextValid || localMinute < nextValid.minuteOfDay)
    ) {
      nextValid = { timestamp, minuteOfDay: localMinute };
    }
  }

  if (nextValid) {
    return nextValid.timestamp;
  }

  throw new RangeError(
    `Could not resolve ${dateKey(date)} at ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} in ${timeZone}`,
  );
}

export function calculateBusinessDeadline({
  startAt,
  targetMinutes,
  calendar,
}: {
  startAt: Date;
  targetMinutes: number;
  calendar: BusinessHoursCalendar;
}): Date {
  if (!Number.isFinite(startAt.getTime())) {
    throw new RangeError('startAt must be a valid date');
  }
  if (!Number.isSafeInteger(targetMinutes) || targetMinutes < 0) {
    throw new RangeError('targetMinutes must be a non-negative safe integer');
  }
  if (targetMinutes > Math.floor(Number.MAX_SAFE_INTEGER / minuteInMilliseconds)) {
    throw new RangeError('targetMinutes is too large to represent in milliseconds');
  }
  const { opensAt, closesAt, workDays, holidays } =
    getCalendarSettings(calendar);

  if (targetMinutes === 0) {
    return new Date(startAt.getTime());
  }

  const dateTime = getLocalDateTime(startAt, calendar.timeZone);
  let date: CalendarDate = {
    year: dateTime.year,
    month: dateTime.month,
    day: dateTime.day,
  };
  let earliestTimestamp = startAt.getTime();
  let remainingMilliseconds = targetMinutes * minuteInMilliseconds;

  for (let daysChecked = 0; daysChecked < 100_000; daysChecked += 1) {
    const weekday = new Date(
      utcTimestamp(date.year, date.month, date.day),
    ).getUTCDay();

    if (workDays.has(weekday) && !holidays.has(dateKey(date))) {
      const opening = zonedMinuteToTimestamp(
        date,
        opensAt,
        calendar.timeZone,
        false,
      );
      const closing = zonedMinuteToTimestamp(
        date,
        closesAt,
        calendar.timeZone,
        true,
      );
      const windowStart = Math.max(earliestTimestamp, opening);
      if (windowStart < closing) {
        const availableMilliseconds = closing - windowStart;
        if (remainingMilliseconds <= availableMilliseconds) {
          return new Date(windowStart + remainingMilliseconds);
        }
        remainingMilliseconds -= availableMilliseconds;
      }
    }

    date = addCalendarDay(date);
    earliestTimestamp = Number.NEGATIVE_INFINITY;
  }

  throw new RangeError('Could not reach the business deadline within 100,000 days');
}

export function calculateBusinessMinutesBetween(
  startAt: Date,
  endAt: Date,
  calendar: BusinessHoursCalendar,
): number {
  if (!Number.isFinite(startAt.getTime())) {
    throw new RangeError('startAt must be a valid date');
  }
  if (!Number.isFinite(endAt.getTime())) {
    throw new RangeError('endAt must be a valid date');
  }

  const { opensAt, closesAt, workDays, holidays } =
    getCalendarSettings(calendar);
  if (endAt.getTime() <= startAt.getTime()) {
    return 0;
  }

  const startLocal = getLocalDateTime(startAt, calendar.timeZone);
  const endLocal = getLocalDateTime(endAt, calendar.timeZone);
  const endDateKey = dateKey(endLocal);
  let date: CalendarDate = {
    year: startLocal.year,
    month: startLocal.month,
    day: startLocal.day,
  };
  let businessMilliseconds = 0;

  for (let daysChecked = 0; daysChecked < 100_000; daysChecked += 1) {
    const weekday = new Date(
      utcTimestamp(date.year, date.month, date.day),
    ).getUTCDay();

    if (workDays.has(weekday) && !holidays.has(dateKey(date))) {
      const opening = zonedMinuteToTimestamp(
        date,
        opensAt,
        calendar.timeZone,
        false,
      );
      const closing = zonedMinuteToTimestamp(
        date,
        closesAt,
        calendar.timeZone,
        true,
      );
      const overlapStart = Math.max(startAt.getTime(), opening);
      const overlapEnd = Math.min(endAt.getTime(), closing);
      if (overlapEnd > overlapStart) {
        businessMilliseconds += overlapEnd - overlapStart;
      }
    }

    if (dateKey(date) === endDateKey) {
      return businessMilliseconds / minuteInMilliseconds;
    }

    date = addCalendarDay(date);
  }

  throw new RangeError(
    'Could not calculate business time within 100,000 days',
  );
}
