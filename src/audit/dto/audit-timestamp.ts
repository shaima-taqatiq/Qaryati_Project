import { ValidateBy } from 'class-validator';


export function parseAuditTimestamp(
  value: unknown,
): { timestamp: string; microseconds: bigint } | undefined {
  if (typeof value !== 'string' || value.length > 32) return undefined;
  const date = /^(\d{4})-(\d{2})-(\d{2})T(.+)(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!date || date[0] !== value) return undefined;
  const [, yearText, monthText, dayText, clock, zone] = date;
  const year = Number(yearText),
    month = Number(monthText),
    day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1])
    return undefined;

  // Preserve basic and reduced-precision ISO times; never accept mixed separators.
  const time = (
    clock.includes(':')
      ? /^(\d{2})(?::(\d{2})(?::(\d{2}))?)?(?:[.,](\d{1,6}))?$/
      : /^(\d{2})(?:(\d{2})(?:(\d{2}))?)?(?:[.,](\d{1,6}))?$/
  ).exec(clock);
  if (!time || time[0] !== clock) return undefined;
  const [, hourText, minuteText, secondText, fraction] = time;
  const hour = Number(hourText),
    minute = Number(minuteText ?? '0'),
    second = Number(secondText ?? '0');
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const offsetHours = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
  const offsetMinutes = zone === 'Z' ? 0 : Number(zone.slice(4, 6));
  // PostgreSQL's numeric timezone displacement is limited to 15:59.
  if (offsetHours > 15 || offsetMinutes > 59) return undefined;
  const offset =
    BigInt((offsetHours * 60 + offsetMinutes) * (zone[0] === '-' ? -1 : 1)) *
    60_000_000n;
  const unitSeconds =
    secondText !== undefined ? 1n : minuteText !== undefined ? 60n : 3600n;
  const local =
    BigInt(hour * 3600 + minute * 60 + second) * 1_000_000n +
    BigInt((fraction ?? '').padEnd(6, '0')) * unitSeconds;
  const wholeSeconds = local / 1_000_000n;
  const normalizedClock = [
    wholeSeconds / 3600n,
    (wholeSeconds / 60n) % 60n,
    wholeSeconds % 60n,
  ]
    .map((part) => part.toString().padStart(2, '0'))
    .join(':');
  const midnight = new Date(0);
  // Date.UTC(year, ...) treats 00..99 as 1900..1999; setUTCFullYear does not.
  midnight.setUTCFullYear(year, month - 1, day);
  midnight.setUTCHours(0, 0, 0, 0);
  return {
    timestamp: `${yearText}-${monthText}-${dayText}T${normalizedClock}.${(local % 1_000_000n).toString().padStart(6, '0')}${zone}`,
    microseconds: BigInt(midnight.getTime()) * 1000n + local - offset,
  };
}

export function IsAuditTimestamp(): PropertyDecorator {
  return ValidateBy({
    name: 'isAuditTimestamp',
    validator: {
      validate: (value) => parseAuditTimestamp(value) !== undefined,
      defaultMessage: (args) =>
        `${args?.property} must be a supported ISO 8601 timestamp with timezone and at most six fractional digits`,
    },
  });
}
