import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateVillageDto } from './create-village.dto';
import { UpdateVillageDto } from './update-village.dto';

describe('Village DTO Validation', () => {
  describe('CreateVillageDto', () => {
    const validData = {
      slug: 'beit-wazan',
      nameAr: '??? ???',
      nameEn: 'Beit Wazan',
      governorateId: 3,
      localAuthorityId: 8,
    };

    it('accepts valid village data', async () => {
      const dto = plainToInstance(CreateVillageDto, validData);
      expect(await validate(dto)).toHaveLength(0);
    });

    it('rejects an invalid slug', async () => {
      const dto = plainToInstance(CreateVillageDto, {
        ...validData,
        slug: 'Beit Wazan!',
      });

      expect(
        (await validate(dto)).some((e) => e.property === 'slug'),
      ).toBe(true);
    });

    it('rejects a missing Arabic name', async () => {
      const { nameAr: _nameAr, ...data } = validData;
      const dto = plainToInstance(CreateVillageDto, data);

      expect(
        (await validate(dto)).some((e) => e.property === 'nameAr'),
      ).toBe(true);
    });

    it('rejects a non-positive governorate ID', async () => {
      const dto = plainToInstance(CreateVillageDto, {
        ...validData,
        governorateId: 0,
      });

      expect(
        (await validate(dto)).some((e) => e.property === 'governorateId'),
      ).toBe(true);
    });

    it('converts numeric string IDs to numbers', async () => {
      const dto = plainToInstance(CreateVillageDto, {
        ...validData,
        governorateId: '3',
        localAuthorityId: '8',
      });

      expect(dto.governorateId).toBe(3);
      expect(dto.localAuthorityId).toBe(8);
      expect(await validate(dto)).toHaveLength(0);
    });
  });

  describe('UpdateVillageDto', () => {
    const validData = {
      nameAr: '??? ???',
      nameEn: 'Beit Wazan',
      governorateId: 3,
      localAuthorityId: 8,
      version: 0,
    };

    it('accepts valid update data including version zero', async () => {
      const dto = plainToInstance(UpdateVillageDto, validData);
      expect(await validate(dto)).toHaveLength(0);
    });

    it('rejects a missing version', async () => {
      const { version: _version, ...data } = validData;
      const dto = plainToInstance(UpdateVillageDto, data);

      expect(
        (await validate(dto)).some((e) => e.property === 'version'),
      ).toBe(true);
    });

    it('rejects a negative version', async () => {
      const dto = plainToInstance(UpdateVillageDto, {
        ...validData,
        version: -1,
      });

      expect(
        (await validate(dto)).some((e) => e.property === 'version'),
      ).toBe(true);
    });

    it('rejects an invalid governorate ID', async () => {
      const dto = plainToInstance(UpdateVillageDto, {
        ...validData,
        governorateId: 0,
      });

      expect(
        (await validate(dto)).some((e) => e.property === 'governorateId'),
      ).toBe(true);
    });
  });
});
