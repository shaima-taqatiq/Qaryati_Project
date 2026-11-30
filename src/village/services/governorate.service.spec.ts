import { NotFoundException } from '@nestjs/common';
import { GovernorateService } from './governorate.service';

describe('GovernorateService', () => {
  const repository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const fixture = {
    id: 4,
    nameAr: 'Test Arabic Name',
    nameEn: 'Test Governorate',
  };

  let service: GovernorateService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new GovernorateService(repository as any);
  });

  it('lists governorates in alphabetical order', async () => {
    repository.find.mockResolvedValue([fixture]);

    await expect(service.findAll()).resolves.toEqual([fixture]);

    expect(repository.find).toHaveBeenCalledWith({
      order: { nameEn: 'ASC' },
    });
  });

  it('returns an empty list', async () => {
    repository.find.mockResolvedValue([]);

    await expect(service.findAll()).resolves.toEqual([]);
  });

  it('returns an existing governorate', async () => {
    repository.findOne.mockResolvedValue(fixture);

    await expect(service.findOne(4)).resolves.toEqual(fixture);

    expect(repository.findOne).toHaveBeenCalledWith({
      where: { id: 4 },
    });
  });

  it('rejects a missing governorate', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.findOne(999)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('creates a governorate', async () => {
    const dto = {
      nameAr: fixture.nameAr,
      nameEn: fixture.nameEn,
    };

    repository.findOne.mockResolvedValue(null);
    repository.create.mockReturnValue(dto);
    repository.save.mockResolvedValue(fixture);

    await expect(service.create(dto)).resolves.toEqual(fixture);

    expect(repository.findOne).toHaveBeenCalledWith({
      where: [{ nameAr: dto.nameAr }, { nameEn: dto.nameEn }],
    });

    expect(repository.create).toHaveBeenCalledWith(dto);
    expect(repository.save).toHaveBeenCalledWith(dto);
  });

  it('rejects duplicate governorate names', async () => {
    repository.findOne.mockResolvedValue(fixture);

    await expect(
      service.create({
        nameAr: fixture.nameAr,
        nameEn: fixture.nameEn,
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Governorate name "Test Arabic Name" already exists',
    });

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('updates an existing governorate', async () => {
    repository.findOne.mockResolvedValue({ ...fixture });
    repository.save.mockImplementation(async (value) => value);

    const result = await service.update(4, {
      nameEn: 'Updated Governorate',
    });

    expect(result).toEqual({
      ...fixture,
      nameEn: 'Updated Governorate',
    });

    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('rejects updating a missing governorate', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(
      service.update(999, { nameEn: 'Updated' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it.each([
    ['governorate_name_ar_key', 'nameAr'],
    ['governorate_name_en_key', 'nameEn'],
  ] as const)('reports the name for %s on update', async (constraint, field) => {
    repository.findOne.mockResolvedValue({ ...fixture });
    repository.save.mockRejectedValue({ driverError: { code: '23505', constraint } });
    await expect(service.update(4, { [field]: 'Duplicate name' })).rejects.toMatchObject({
      status: 409,
      message: 'Governorate name "Duplicate name" already exists',
    });
  });

  it('reports a unique constraint violation after the create lookup', async () => {
    const dto = { nameAr: fixture.nameAr, nameEn: fixture.nameEn };
    repository.findOne.mockResolvedValue(null);
    repository.create.mockReturnValue(dto);
    repository.save.mockRejectedValue({
      driverError: { code: '23505', constraint: 'governorate_name_en_key' },
    });
    await expect(service.create(dto)).rejects.toMatchObject({
      status: 409,
      message: 'Governorate name "Test Governorate" already exists',
    });
  });

  it('propagates persistence failures', async () => {
    const error = new Error('Database failure');

    repository.findOne.mockResolvedValue({ ...fixture });
    repository.save.mockRejectedValue(error);

    await expect(service.update(4, { nameEn: 'Updated' })).rejects.toBe(error);
  });
});
