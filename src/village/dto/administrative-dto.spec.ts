import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { CreateGovernorateDto } from './create-governorate.dto';
import { UpdateGovernorateDto } from './update-governorate.dto';
import { CreateLocalAuthorityDto } from './create-local-authority.dto';
import { UpdateLocalAuthorityDto } from './update-local-authority.dto';

describe('Administrative DTO validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validate = (metatype: new () => unknown, value: unknown) =>
    pipe.transform(value, {
      type: 'body',
      metatype,
    });

  const governorate = {
    nameAr: 'Test Arabic Name',
    nameEn: 'Test Governorate',
  };

  const authority = {
    governorateId: 4,
    nameAr: 'Test Arabic Name',
    nameEn: 'Test Authority',
    authorityType: 'MUNICIPALITY',
  };

  it('accepts a valid governorate', async () => {
    await expect(
      validate(CreateGovernorateDto, governorate),
    ).resolves.toMatchObject(governorate);
  });

  it.each([
    {},
    { nameAr: '', nameEn: 'Test' },
    { nameAr: 'Test', nameEn: 123 },
    { ...governorate, nameAr: 'a'.repeat(101) },
    { ...governorate, nameEn: 'a'.repeat(101) },
    { ...governorate, id: 5 },
  ])('rejects invalid governorate input %#', async (body) => {
    await expect(validate(CreateGovernorateDto, body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('accepts a partial governorate update', async () => {
    await expect(
      validate(UpdateGovernorateDto, {
        nameEn: 'Updated',
      }),
    ).resolves.toMatchObject({
      nameEn: 'Updated',
    });
  });

  it.each([1, 42, Number.MAX_SAFE_INTEGER])(
    'accepts safe governorate ID %s',
    async (governorateId) => {
      await expect(
        validate(CreateLocalAuthorityDto, {
          ...authority,
          governorateId,
        }),
      ).resolves.toMatchObject({ governorateId });
    },
  );

  it.each([
    0,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    '4',
    'invalid',
    [],
    {},
    true,
  ])('rejects invalid governorate ID %#', async (governorateId) => {
    await expect(
      validate(CreateLocalAuthorityDto, {
        ...authority,
        governorateId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      validate(UpdateLocalAuthorityDto, {
        governorateId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([undefined, null])(
    'rejects missing create governorate ID %#',
    async (governorateId) => {
      await expect(
        validate(CreateLocalAuthorityDto, {
          ...authority,
          governorateId,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it.each(['MUNICIPALITY', 'VILLAGE_COUNCIL', 'JOINT_COUNCIL', 'OTHER'])(
    'accepts authority type %s',
    async (authorityType) => {
      await expect(
        validate(CreateLocalAuthorityDto, {
          ...authority,
          authorityType,
        }),
      ).resolves.toMatchObject({ authorityType });
    },
  );

  it.each([
    { ...authority, authorityType: 'INVALID' },
    { ...authority, nameAr: '' },
    { ...authority, nameAr: 'a'.repeat(151) },
    { ...authority, nameEn: 'a'.repeat(151) },
    { ...authority, nameEn: 123 },
    { ...authority, unexpected: true },
  ])('rejects invalid authority input %#', async (body) => {
    await expect(
      validate(CreateLocalAuthorityDto, body),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a partial authority update', async () => {
    await expect(
      validate(UpdateLocalAuthorityDto, {
        nameEn: 'Updated',
      }),
    ).resolves.toMatchObject({
      nameEn: 'Updated',
    });
  });

  describe('Update DTO null handling', () => {
    it.each(['nameAr', 'nameEn'])(
      'rejects null for required governorate field %s',
      async (field) => {
        await expect(
          validate(UpdateGovernorateDto, {
            [field]: null,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['governorateId', 'nameAr', 'authorityType'])(
      'rejects null for required authority field %s',
      async (field) => {
        await expect(
          validate(UpdateLocalAuthorityDto, {
            [field]: null,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('allows null for optional authority nameEn', async () => {
      await expect(
        validate(UpdateLocalAuthorityDto, {
          nameEn: null,
        }),
      ).resolves.toMatchObject({
        nameEn: null,
      });
    });
  });
});
