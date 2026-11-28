import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';

import {
  CreateNearbyPlaceDto,
  NearbyPlaceVersionQueryDto,
  UpdateNearbyPlaceDto,
} from './nearby-place.dto';
import { PutVillageLocationDto } from './put-village-location.dto';

// Same options as the global pipe in src/main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const run = <T>(
  metatype: new () => T,
  value: unknown,
  type: 'body' | 'query' = 'body',
): Promise<T> => pipe.transform(value, { type, metatype }) as Promise<T>;

const failure = async (
  metatype: new () => unknown,
  value: unknown,
  type: 'body' | 'query' = 'body',
): Promise<string> => {
  try {
    await run(metatype, value, type);
  } catch (error) {
    return JSON.stringify((error as { response: unknown }).response);
  }
  throw new Error('expected validation to fail');
};

describe('PutVillageLocationDto', () => {
  const valid = {
    latitude: 31.9041,
    longitude: 35.2044,
    description: 'on a ridge',
    elevationM: 550.5,
    areaKm2: 12.345,
  };

  it('accepts a full location without a version (creation)', async () => {
    await expect(run(PutVillageLocationDto, valid)).resolves.toBeDefined();
  });

  it('accepts an empty body: everything null', async () => {
    await expect(run(PutVillageLocationDto, {})).resolves.toBeDefined();
  });

  it('accepts explicit nulls to clear values', async () => {
    await expect(
      run(PutVillageLocationDto, {
        version: 3,
        latitude: null,
        longitude: null,
        description: null,
        elevationM: null,
        areaKm2: null,
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    ['latitude only', { latitude: 31.9 }],
    ['longitude only', { longitude: 35.2 }],
    ['latitude with a null longitude', { latitude: 31.9, longitude: null }],
  ])('rejects %s: the pair must be set together', async (_name, body) => {
    expect(await failure(PutVillageLocationDto, body)).toContain(
      'latitude and longitude must be provided together',
    );
  });

  it.each([
    ['latitude', 90.000001],
    ['latitude', -90.000001],
    ['longitude', 180.1],
    ['longitude', -180.1],
  ])('rejects %s=%s as out of range', async (field, value) => {
    const body = { latitude: 1, longitude: 1, [field]: value };
    expect(await failure(PutVillageLocationDto, body)).toContain(field);
  });

  it('accepts the coordinate boundaries', async () => {
    await expect(
      run(PutVillageLocationDto, { latitude: -90, longitude: 180 }),
    ).resolves.toBeDefined();
    await expect(
      run(PutVillageLocationDto, { latitude: 90, longitude: -180 }),
    ).resolves.toBeDefined();
  });

  it('rejects more than 6 decimal places (NUMERIC(9,6))', async () => {
    expect(
      await failure(PutVillageLocationDto, { latitude: 1.1234567, longitude: 1 }),
    ).toContain('latitude');
  });

  it.each([
    [-501, true],
    [-500, false],
    [9000, false],
    [9000.01, true],
  ])('elevation %s fails=%s (sanity range -500..9000)', async (elevationM, fails) => {
    if (fails) {
      expect(await failure(PutVillageLocationDto, { elevationM })).toContain('elevationM');
    } else {
      await expect(
        run(PutVillageLocationDto, { elevationM }),
      ).resolves.toBeDefined();
    }
  });

  it('rejects elevation with more than 2 decimals', async () => {
    expect(await failure(PutVillageLocationDto, { elevationM: 1.234 })).toContain('elevationM');
  });

  it.each([
    [-0.001, true],
    [0, false],
    [999999.999, false],
    [1000000, true],
  ])('area %s fails=%s (0..999999.999)', async (areaKm2, fails) => {
    if (fails) {
      expect(await failure(PutVillageLocationDto, { areaKm2 })).toContain('areaKm2');
    } else {
      await expect(run(PutVillageLocationDto, { areaKm2 })).resolves.toBeDefined();
    }
  });

  it('rejects text instead of a number', async () => {
    expect(await failure(PutVillageLocationDto, { elevationM: '550' })).toContain('elevationM');
  });

  it.each(['geocodeProvider', 'geocodedAt', 'updatedBy', 'villageId'])(
    'rejects %s: it is not writable through this API',
    async (field) => {
      expect(
        await failure(PutVillageLocationDto, { [field]: 'x' }),
      ).toContain(`${field} should not exist`);
    },
  );

  it('requires the version, when given, to be an integer >= 0', async () => {
    for (const version of [-1, 1.5, '2']) {
      expect(await failure(PutVillageLocationDto, { version })).toContain('version');
    }
  });

  it('limits the description length', async () => {
    expect(
      await failure(PutVillageLocationDto, { description: 'x'.repeat(5001) }),
    ).toContain('description');
  });
});

describe('CreateNearbyPlaceDto / UpdateNearbyPlaceDto', () => {
  const valid = {
    name: 'Nablus',
    placeType: 'CITY',
    distanceKm: 12.5,
    direction: 'NE',
  };

  it('accepts a minimal body (name and type only)', async () => {
    await expect(
      run(CreateNearbyPlaceDto, { name: 'Nablus', placeType: 'CITY' }),
    ).resolves.toBeDefined();
  });

  it('accepts a full body with a village link', async () => {
    await expect(
      run(CreateNearbyPlaceDto, { ...valid, placeType: 'VILLAGE', nearbyVillageId: 7 }),
    ).resolves.toBeDefined();
  });

  it('trims the name', async () => {
    const dto = await run(CreateNearbyPlaceDto, { ...valid, name: '  Nablus  ' });
    expect(dto.name).toBe('Nablus');
  });

  it.each(['', '   ', undefined, null, 5])('rejects name=%s', async (name) => {
    expect(await failure(CreateNearbyPlaceDto, { ...valid, name })).toContain('name');
  });

  it('limits the name to 150 characters', async () => {
    await expect(
      run(CreateNearbyPlaceDto, { ...valid, name: 'x'.repeat(150) }),
    ).resolves.toBeDefined();
    expect(
      await failure(CreateNearbyPlaceDto, { ...valid, name: 'x'.repeat(151) }),
    ).toContain('name');
  });

  it.each(['TOWN', 'village', undefined, null])('rejects placeType=%s', async (placeType) => {
    expect(await failure(CreateNearbyPlaceDto, { ...valid, placeType })).toContain('placeType');
  });

  it.each(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'])(
    'accepts direction %s',
    async (direction) => {
      await expect(
        run(CreateNearbyPlaceDto, { ...valid, direction }),
      ).resolves.toBeDefined();
    },
  );

  it.each(['NNE', 'north', 'n', 'UP', ''])('rejects direction %s', async (direction) => {
    expect(await failure(CreateNearbyPlaceDto, { ...valid, direction })).toContain('direction');
  });

  it('accepts null to clear optional fields', async () => {
    await expect(
      run(CreateNearbyPlaceDto, {
        ...valid,
        nearbyVillageId: null,
        distanceKm: null,
        direction: null,
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    [-0.01, true],
    [0, false],
    [99999.99, false],
    [100000, true],
    [1.234, true],
  ])('distanceKm %s fails=%s', async (distanceKm, fails) => {
    if (fails) {
      expect(await failure(CreateNearbyPlaceDto, { ...valid, distanceKm })).toContain('distanceKm');
    } else {
      await expect(
        run(CreateNearbyPlaceDto, { ...valid, distanceKm }),
      ).resolves.toBeDefined();
    }
  });

  it.each([0, -1, 1.5, '0x7', '7.0', ''])('rejects nearbyVillageId=%s', async (nearbyVillageId) => {
    expect(
      await failure(CreateNearbyPlaceDto, { ...valid, placeType: 'VILLAGE', nearbyVillageId }),
    ).toContain('nearbyVillageId');
  });

  it('rejects unknown properties such as the version on POST', async () => {
    expect(await failure(CreateNearbyPlaceDto, { ...valid, version: 1 })).toContain(
      'version should not exist',
    );
    expect(await failure(CreateNearbyPlaceDto, { ...valid, villageId: 3 })).toContain(
      'villageId should not exist',
    );
  });

  it('PUT requires the version', async () => {
    await expect(
      run(UpdateNearbyPlaceDto, { ...valid, version: 2 }),
    ).resolves.toBeDefined();
    for (const version of [undefined, -1, 1.5, '2']) {
      expect(await failure(UpdateNearbyPlaceDto, { ...valid, version })).toContain('version');
    }
  });
});

describe('NearbyPlaceVersionQueryDto (DELETE ?version=)', () => {
  it('coerces the query string to a number', async () => {
    const dto = await run(NearbyPlaceVersionQueryDto, { version: '3' }, 'query');
    expect(dto.version).toBe(3);
  });

  it.each([undefined, 'abc', '-1', '1.5'])('rejects version=%s', async (version) => {
    expect(
      await failure(NearbyPlaceVersionQueryDto, { version }, 'query'),
    ).toContain('version');
  });
});
