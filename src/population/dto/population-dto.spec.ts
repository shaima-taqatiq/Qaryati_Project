import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';

import { DataStatus } from '../../common/verification/data-status.enum';
import { CreatePopulationDto } from './create-population.dto';
import { ListPopulationQueryDto } from './list-population-query.dto';
import { PopulationVersionQueryDto } from './population-version-query.dto';
import { ReopenPopulationDto } from './reopen-population.dto';
import { UpdatePopulationDto } from './update-population.dto';
import { UpdatePopulationStatusDto } from './update-population-status.dto';

// Same options as the global pipe in src/main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const run = <T>(metatype: new () => T, body: unknown): Promise<T> =>
  pipe.transform(body, { type: 'body', metatype }) as Promise<T>;

const rejectedFields = async (
  metatype: new () => unknown,
  body: unknown,
): Promise<string> => {
  try {
    await run(metatype, body);
  } catch (error) {
    return JSON.stringify((error as { response: unknown }).response);
  }
  throw new Error('expected validation to fail');
};

describe('UpdatePopulationDto', () => {
  it('accepts a version with the editable fields', async () => {
    const dto = await run(UpdatePopulationDto, {
      version: 2,
      populationValue: 1500,
      referenceDate: '2020-06-30',
      note: 'corrected',
    });

    expect(dto.populationValue).toBe(1500);
  });

  it('accepts a version alone (a no-op update)', async () => {
    await expect(run(UpdatePopulationDto, { version: 0 })).resolves.toBeDefined();
  });

  it('accepts null to clear referenceDate and note', async () => {
    await expect(
      run(UpdatePopulationDto, { version: 1, referenceDate: null, note: null }),
    ).resolves.toBeDefined();
  });

  it('requires a version', async () => {
    expect(await rejectedFields(UpdatePopulationDto, { populationValue: 1 }))
      .toContain('version');
  });

  it.each(['sourceId', 'referenceYear'])(
    'rejects %s: the claim identity is immutable',
    async (field) => {
      const message = await rejectedFields(UpdatePopulationDto, {
        version: 1,
        [field]: 2020,
      });

      expect(message).toContain(`${field} should not exist`);
    },
  );

  it('rejects a negative value and a malformed date', async () => {
    expect(
      await rejectedFields(UpdatePopulationDto, {
        version: 1,
        populationValue: -1,
      }),
    ).toContain('populationValue');
    expect(
      await rejectedFields(UpdatePopulationDto, {
        version: 1,
        referenceDate: '30/06/2020',
      }),
    ).toContain('referenceDate');
  });
});

describe('UpdatePopulationStatusDto', () => {
  it('accepts VERIFIED without a reason', async () => {
    const dto = await run(UpdatePopulationStatusDto, {
      status: DataStatus.VERIFIED,
      version: 3,
    });

    expect(dto.status).toBe(DataStatus.VERIFIED);
  });

  it('accepts VERIFIED with a null reason', async () => {
    await expect(
      run(UpdatePopulationStatusDto, {
        status: DataStatus.VERIFIED,
        version: 3,
        reason: null,
      }),
    ).resolves.toBeDefined();
  });

  it('accepts and trims a VERIFIED reason', async () => {
    const dto = await run(UpdatePopulationStatusDto, {
      status: DataStatus.VERIFIED,
      version: 3,
      reason: '  matches census table 4  ',
    });

    expect(dto.reason).toBe('matches census table 4');
  });

  it('rejects a blank reason even for VERIFIED', async () => {
    expect(
      await rejectedFields(UpdatePopulationStatusDto, {
        status: DataStatus.VERIFIED,
        version: 3,
        reason: '   ',
      }),
    ).toContain('reason');
  });

  it('requires a reason for REJECTED', async () => {
    expect(
      await rejectedFields(UpdatePopulationStatusDto, {
        status: DataStatus.REJECTED,
        version: 3,
      }),
    ).toContain('reason');
  });

  it('rejects a blank or whitespace-only REJECTED reason', async () => {
    for (const reason of ['', '   ', null]) {
      expect(
        await rejectedFields(UpdatePopulationStatusDto, {
          status: DataStatus.REJECTED,
          version: 3,
          reason,
        }),
      ).toContain('reason');
    }
  });

  it('accepts a REJECTED reason', async () => {
    const dto = await run(UpdatePopulationStatusDto, {
      status: DataStatus.REJECTED,
      version: 3,
      reason: 'figure belongs to 2018',
    });

    expect(dto.reason).toBe('figure belongs to 2018');
  });

  it.each([DataStatus.PENDING, DataStatus.DISPUTED, 'BOGUS', undefined])(
    'rejects status %s: only a review decision can be requested',
    async (status) => {
      expect(
        await rejectedFields(UpdatePopulationStatusDto, { status, version: 3 }),
      ).toContain('status');
    },
  );

  it('requires an integer version >= 0', async () => {
    for (const version of [undefined, -1, 1.5, '3']) {
      expect(
        await rejectedFields(UpdatePopulationStatusDto, {
          status: DataStatus.VERIFIED,
          version,
        }),
      ).toContain('version');
    }
  });

  it('limits the reason to 1000 characters', async () => {
    expect(
      await rejectedFields(UpdatePopulationStatusDto, {
        status: DataStatus.REJECTED,
        version: 3,
        reason: 'x'.repeat(1001),
      }),
    ).toContain('reason');
  });

  it('rejects unknown properties', async () => {
    expect(
      await rejectedFields(UpdatePopulationStatusDto, {
        status: DataStatus.VERIFIED,
        version: 3,
        verifiedBy: 9,
      }),
    ).toContain('verifiedBy should not exist');
  });
});

describe('ReopenPopulationDto', () => {
  it('accepts a version and a reason, trimming the reason', async () => {
    const dto = await run(ReopenPopulationDto, {
      version: 4,
      reason: '  transcription error  ',
    });

    expect(dto.reason).toBe('transcription error');
  });

  it('requires a non-blank reason', async () => {
    for (const reason of [undefined, '', '   ', null]) {
      expect(
        await rejectedFields(ReopenPopulationDto, { version: 4, reason }),
      ).toContain('reason');
    }
  });

  it('requires an integer version >= 0', async () => {
    for (const version of [undefined, -1, 1.5]) {
      expect(
        await rejectedFields(ReopenPopulationDto, { version, reason: 'x' }),
      ).toContain('version');
    }
  });

  it('rejects a status field', async () => {
    expect(
      await rejectedFields(ReopenPopulationDto, {
        version: 4,
        reason: 'x',
        status: DataStatus.PENDING,
      }),
    ).toContain('status should not exist');
  });
});

const INT_MAX = 2147483647;
const validCreate = { populationValue: 1500, referenceYear: 1945, sourceId: 1 };

describe('populationValue bounds (PostgreSQL INTEGER)', () => {
  it.each([0, 1500, INT_MAX, '42'])('accepts %p on create and update', async (populationValue) => {
    const created = await run(CreatePopulationDto, { ...validCreate, populationValue });
    expect(created.populationValue).toBe(Number(populationValue));
    const updated = await run(UpdatePopulationDto, { version: 1, populationValue });
    expect(updated.populationValue).toBe(Number(populationValue));
  });

  it.each([
    INT_MAX + 1, '2147483648', -1, 1.5, '1.5', 'abc', '', ' ', true, '0x10', '1e3', [5],
  ])('rejects %p on create and update', async (populationValue) => {
    await expect(run(CreatePopulationDto, { ...validCreate, populationValue })).rejects.toThrow();
    await expect(run(UpdatePopulationDto, { version: 1, populationValue })).rejects.toThrow();
  });

  // On update an optional null means "unchanged" (the service keeps the
  // stored value; the column is NOT NULL), so only create rejects it.
  it('rejects null on create', async () => {
    await expect(run(CreatePopulationDto, { ...validCreate, populationValue: null })).rejects.toThrow();
  });

  it('still forbids changing sourceId or referenceYear on update', async () => {
    expect(await rejectedFields(UpdatePopulationDto, { version: 1, sourceId: 2 })).toContain('sourceId');
    expect(await rejectedFields(UpdatePopulationDto, { version: 1, referenceYear: 1950 })).toContain('referenceYear');
  });
});

describe('ListPopulationQueryDto', () => {
  const query = <T>(value: unknown) =>
    pipe.transform(value, { type: 'query', metatype: ListPopulationQueryDto }) as Promise<T>;

  it('keeps the pagination defaults without a filter', async () => {
    await expect(query({})).resolves.toMatchObject({ page: 1, size: 20 });
    expect((await query<ListPopulationQueryDto>({})).dataStatus).toBeUndefined();
  });

  it.each(Object.values(DataStatus))('accepts dataStatus=%s', async (dataStatus) => {
    await expect(query({ dataStatus })).resolves.toMatchObject({ dataStatus });
  });

  it('combines the filter with pagination', async () => {
    await expect(query({ dataStatus: 'DISPUTED', page: '2', size: '50' }))
      .resolves.toMatchObject({ dataStatus: 'DISPUTED', page: 2, size: 50 });
  });

  it.each(['verified', 'APPROVED', '', ['VERIFIED']])('rejects dataStatus=%p', async (dataStatus) => {
    await expect(query({ dataStatus })).rejects.toThrow();
  });

  it.each([{ page: '0' }, { size: '101' }, { page: 'x' }])('rejects invalid pagination %p', async (value) => {
    await expect(query(value)).rejects.toThrow();
  });

  it('rejects unknown query parameters', async () => {
    await expect(query({ status: 'VERIFIED' })).rejects.toThrow();
  });
});

describe('sourceId and referenceYear on create', () => {
  it.each([
    [{ sourceId: '7', referenceYear: '1945' }, { sourceId: 7, referenceYear: 1945 }],
    [{ sourceId: Number.MAX_SAFE_INTEGER }, { sourceId: Number.MAX_SAFE_INTEGER }],
  ])('accepts %p', async (over, expected) => {
    await expect(run(CreatePopulationDto, { ...validCreate, ...over })).resolves.toMatchObject(expected);
  });

  it.each([true, '', ' ', '0x10', '1e3', '1.5', 0, -1, '9007199254740993', Number.MAX_SAFE_INTEGER + 1, null, [7]])(
    'rejects sourceId %p instead of coercing it', async (sourceId) => {
      expect(await rejectedFields(CreatePopulationDto, { ...validCreate, sourceId })).toContain('sourceId');
    },
  );

  it.each([true, '', ' ', '0x7A9', '1.945e3', 1945.5, '1945.0', null, [1945]])(
    'rejects referenceYear %p instead of coercing it', async (referenceYear) => {
      expect(await rejectedFields(CreatePopulationDto, { ...validCreate, referenceYear })).toContain('referenceYear');
    },
  );
});

describe('PopulationVersionQueryDto (DELETE ?version=)', () => {
  const query = (value: unknown) =>
    pipe.transform(value, { type: 'query', metatype: PopulationVersionQueryDto });

  it.each(['0', '3', String(Number.MAX_SAFE_INTEGER)])('accepts version=%s exactly', async (version) => {
    await expect(query({ version })).resolves.toMatchObject({ version: Number(version) });
  });

  it.each([undefined, '', '-1', '1.5', 'abc', '9007199254740993', ['1']])('rejects version=%p', async (version) => {
    await expect(query({ version })).rejects.toThrow();
  });
});

describe('note length', () => {
  it('accepts 5000 characters and rejects 5001 on create and update', async () => {
    await expect(run(CreatePopulationDto, { ...validCreate, note: 'x'.repeat(5000) })).resolves.toBeDefined();
    expect(await rejectedFields(CreatePopulationDto, { ...validCreate, note: 'x'.repeat(5001) })).toContain('note');
    await expect(run(UpdatePopulationDto, { version: 1, note: 'x'.repeat(5000) })).resolves.toBeDefined();
    expect(await rejectedFields(UpdatePopulationDto, { version: 1, note: 'x'.repeat(5001) })).toContain('note');
  });
});
