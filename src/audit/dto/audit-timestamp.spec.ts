import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditQueryDto } from './audit-query.dto';
import { parseAuditTimestamp } from './audit-timestamp';

describe('Audit timestamp contract', () => {
  it.each([
    ['2026-11-20T12:30:45Z', '2026-11-20T12:30:45.000000Z'],
    ['2026-11-20T12:30:45.123456+02:00', '2026-11-20T12:30:45.123456+02:00'],
    ['2026-11-20T12:30:45,123456-05:30', '2026-11-20T12:30:45.123456-05:30'],
    ['2026-11-20T123045Z', '2026-11-20T12:30:45.000000Z'],
    ['2026-11-20T12:30Z', '2026-11-20T12:30:00.000000Z'],
    ['2026-11-20T12Z', '2026-11-20T12:00:00.000000Z'],
    ['2026-11-20T12.5Z', '2026-11-20T12:30:00.000000Z'],
    ['2026-11-20T12:30.5Z', '2026-11-20T12:30:30.000000Z'],
    ['2026-11-20T1230.5Z', '2026-11-20T12:30:30.000000Z'],
    ['2024-02-29T00:00:00+15:59', '2024-02-29T00:00:00.000000+15:59'],
    ['2000-02-29T23:59:59-15:59', '2000-02-29T23:59:59.000000-15:59'],
    ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000000Z'],
    ['9999-12-31T23:59:59.999999-00:00', '9999-12-31T23:59:59.999999-00:00'],
  ])(
    'accepts and normalizes %s without depending on Date.parse',
    async (input, timestamp) => {
      expect(parseAuditTimestamp(input)?.timestamp).toBe(timestamp);
      expect(
        await validate(
          plainToInstance(AuditQueryDto, { from: input, to: input }),
        ),
      ).toEqual([]);
    },
  );

  it.each([
    '2026-11-20T00:00:00+16:00',
    '2026-11-20T00:00:00-16:00',
    '2026-11-20T00:00:00+23:59',
    '2026-11-20T00:00:00+02:60',
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-00-01T00:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-11-00T00:00:00Z',
    '0000-01-01T00:00:00Z',
    '10000-01-01T00:00:00Z',
    '2026-11-20T24:00:00Z',
    '2026-11-20T12:60:00Z',
    '2026-11-20T12:30:60Z',
    '2026-11-20T12:3045Z',
    '2026-11-20T1230:45Z',
    '2026-11-20T12:30:45.1234567Z',
    '2026-11-20T12:30:45.Z',
    '2026-11-20T12:30:45',
    '2026-11-20',
    '2026-11-20 12:30:45Z',
    '2026-W47-5T12:30:45Z',
    '2026-324T12:30:45Z',
    '2026-11-20T12:30:45+0200',
    '2026-11-20T12:30:45 Europe/Jerusalem',
    '2026-11-20T12:30:45Z\n',
    ' 2026-11-20T12:30:45Z',
    '',
  ])(
    'rejects unsupported or invalid input %j for both bounds',
    async (input) => {
      expect(parseAuditTimestamp(input)).toBeUndefined();
      const errors = await validate(
        plainToInstance(AuditQueryDto, { from: input, to: input }),
      );
      expect(errors.map((error) => error.property).sort()).toEqual([
        'from',
        'to',
      ]);
    },
  );

  it.each([
    null,
    undefined,
    1732060800000,
    new Date(),
    ['2026-11-20T00:00:00Z'],
    {},
  ])('does not coerce non-string values (%#)', (value) => {
    expect(parseAuditTimestamp(value)).toBeUndefined();
  });

  it('compares equivalent instants across offsets, leap days and year boundaries exactly', () => {
    for (const [a, b] of [
      ['2026-01-01T00:15:00.000001+02:00', '2025-12-31T22:15:00.000001Z'],
      ['2024-03-01T00:30:00+01:00', '2024-02-29T23:30:00Z'],
      ['2026-11-20T00:00:00-05:30', '2026-11-20T05:30:00Z'],
      ['0001-01-01T00:00:00Z', '0001-01-01T01:00:00+01:00'],
    ])
      expect(parseAuditTimestamp(a)!.microseconds).toBe(
        parseAuditTimestamp(b)!.microseconds,
      );
    expect(
      parseAuditTimestamp('2026-11-20T00:00:00.000002Z')!.microseconds -
        parseAuditTimestamp('2026-11-20T00:00:00.000001Z')!.microseconds,
    ).toBe(1n);
  });
});
