import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';

import { DataStatus } from '../../common/verification/data-status.enum';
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
