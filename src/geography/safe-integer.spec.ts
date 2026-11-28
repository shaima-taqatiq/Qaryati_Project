import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { NearbyPlaceController } from './controllers/nearby-place.controller';
import { VillageLocationController } from './controllers/village-location.controller';
import { ListNearbyPlacesQueryDto } from './dto/list-nearby-places-query.dto';
import { CreateNearbyPlaceDto, UpdateNearbyPlaceDto, NearbyPlaceVersionQueryDto } from './dto/nearby-place.dto';
import { PutVillageLocationDto } from './dto/put-village-location.dto';
import { ParseSafeIdPipe } from '../common/utils/safe-integer';

const MAX = Number.MAX_SAFE_INTEGER;
const validation = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const validate = (metatype: new () => unknown, value: unknown, type: 'body' | 'query' = 'body') =>
  validation.transform(value, { type, metatype });

describe('Geography safe integer inputs', () => {
  const idPipe = new ParseSafeIdPipe();

  it.each(['1', '42', String(MAX)])('accepts route ID %s exactly', (value) => {
    expect(idPipe.transform(value)).toBe(Number(value));
  });

  it.each(['0', '-1', '1.5', '', ' ', '1e2', '0x10', String(MAX + 1),
    '9007199254740993', '9007199254740990.5', ['1'], undefined])(
    'rejects invalid or lossy route ID %s', (value) => {
      expect(() => idPipe.transform(value)).toThrow(BadRequestException);
    },
  );

  it.each([NearbyPlaceController, VillageLocationController])(
    'protects every ID parameter on %p', (controller) => {
      let checked = 0;
      for (const method of Object.getOwnPropertyNames(controller.prototype)) {
        const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) ?? {};
        for (const arg of Object.values(args) as { data?: string; pipes: unknown[] }[]) {
          if (arg.data === 'id' || arg.data === 'villageId') {
            expect(arg.pipes).toContain(ParseSafeIdPipe);
            checked++;
          }
        }
      }
      expect(checked).toBe(controller === NearbyPlaceController ? 8 : 2);
    },
  );

  const bodies = [
    { name: 'linked ID on create', dto: CreateNearbyPlaceDto, field: 'nearbyVillageId', base: { name: 'Village', placeType: 'VILLAGE' }, min: 1 },
    { name: 'linked ID on replace', dto: UpdateNearbyPlaceDto, field: 'nearbyVillageId', base: { name: 'Village', placeType: 'VILLAGE', version: 0 }, min: 1 },
    { name: 'nearby version', dto: UpdateNearbyPlaceDto, field: 'version', base: { name: 'City', placeType: 'CITY' }, min: 0 },
    { name: 'location version', dto: PutVillageLocationDto, field: 'version', base: {}, min: 0 },
  ];
  describe.each(bodies)('$name', ({ dto, field, base, min }) => {
    it.each([1, 42, MAX])('accepts %s', async (value) => {
      await expect(validate(dto, { ...base, [field]: value })).resolves.toMatchObject({ [field]: value });
    });
    it('allows zero only for versions', async () => {
      const result = validate(dto, { ...base, [field]: 0 });
      if (min === 0) await expect(result).resolves.toMatchObject({ [field]: 0 });
      else await expect(result).rejects.toBeInstanceOf(BadRequestException);
    });
    it.each([-1, 1.5, MAX + 1, Number('9007199254740993'), '9007199254740993', '0x10', '1e2'])(
      'rejects %s', async (value) => {
        await expect(validate(dto, { ...base, [field]: value })).rejects.toBeInstanceOf(BadRequestException);
      },
    );
    it('accepts the decimal-string linked ID that GET returns, but keeps versions strict', async () => {
      const result = validate(dto, { ...base, [field]: '42' });
      if (field === 'nearbyVillageId') await expect(result).resolves.toMatchObject({ [field]: 42 });
      else await expect(result).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('version query', () => {
    it.each(['0', '1', String(MAX)])('accepts %s exactly', async (version) => {
      await expect(validate(NearbyPlaceVersionQueryDto, { version }, 'query')).resolves.toMatchObject({ version: Number(version) });
    });
    it.each(['-1', '1.5', '', ' ', '1e2', String(MAX + 1), '9007199254740993',
      '9007199254740990.5', '1.00000000000000001', ['1']])('rejects %s before lossy conversion', async (version) => {
      await expect(validate(NearbyPlaceVersionQueryDto, { version }, 'query')).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('pagination query', () => {
    it('preserves defaults and ordinary pagination', async () => {
      await expect(validate(ListNearbyPlacesQueryDto, {}, 'query')).resolves.toMatchObject({ page: 1, size: 20 });
      await expect(validate(ListNearbyPlacesQueryDto, { page: '2', size: '100' }, 'query')).resolves.toMatchObject({ page: 2, size: 100 });
    });
    it('accepts a safe page boundary but retains the existing size limit', async () => {
      await expect(validate(ListNearbyPlacesQueryDto, { page: String(MAX), size: '1' }, 'query')).resolves.toMatchObject({ page: MAX, size: 1 });
      await expect(validate(ListNearbyPlacesQueryDto, { size: String(MAX) }, 'query')).rejects.toBeInstanceOf(BadRequestException);
    });
    it.each([
      [{ page: String(MAX) }],
      [{ page: String(MAX), size: '100' }],
      // (90071992547411 - 1) * 100 = 9007199254741000 > MAX_SAFE_INTEGER
      [{ page: '90071992547411', size: '100' }],
    ])('rejects a page/size pair whose offset is not a safe integer %j', async (query) => {
      await expect(validate(ListNearbyPlacesQueryDto, query, 'query')).rejects.toBeInstanceOf(BadRequestException);
    });
    it.each(['0', '-1', '1.5', String(MAX + 1), '9007199254740993', '9007199254740990.5', '1.00000000000000001', ''])(
      'rejects invalid pagination %s', async (value) => {
        for (const field of ['page', 'size']) {
          await expect(validate(ListNearbyPlacesQueryDto, { [field]: value }, 'query')).rejects.toBeInstanceOf(BadRequestException);
        }
      },
    );
  });
});
