import { NotFoundException } from '@nestjs/common';
import { LocalAuthorityService } from './local-authority.service';

describe('LocalAuthorityService extended coverage', () => {
  const repository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const governorates = {
    findOne: jest.fn(),
  };

  const dto = {
    governorateId: 4,
    nameAr: 'Test Arabic Name',
    nameEn: 'Test Authority',
    authorityType: 'MUNICIPALITY',
  };

  const fixture = {
    id: 10,
    ...dto,
  };

  let service: LocalAuthorityService;

  beforeEach(() => {
    jest.resetAllMocks();

    service = new LocalAuthorityService(repository as any, governorates as any);
  });

  it('lists all authorities', async () => {
    repository.find.mockResolvedValue([fixture]);

    await expect(service.findAll()).resolves.toEqual([fixture]);

    expect(repository.find).toHaveBeenCalledWith({
      where: {},
      order: { nameEn: 'ASC' },
    });
  });

  it('filters authorities by governorate', async () => {
    repository.find.mockResolvedValue([fixture]);

    await expect(service.findAll(4)).resolves.toEqual([fixture]);

    expect(repository.find).toHaveBeenCalledWith({
      where: { governorateId: 4 },
      order: { nameEn: 'ASC' },
    });
  });

  it('returns an empty list', async () => {
    repository.find.mockResolvedValue([]);

    await expect(service.findAll()).resolves.toEqual([]);
  });

  it('returns an existing authority', async () => {
    repository.findOne.mockResolvedValue(fixture);

    await expect(service.findOne(10)).resolves.toEqual(fixture);

    expect(repository.findOne).toHaveBeenCalledWith({
      where: { id: 10 },
    });
  });

  it('rejects a missing authority', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.findOne(999)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('creates an authority in an existing governorate', async () => {
    governorates.findOne.mockResolvedValue({ id: 4 });
    repository.findOne.mockResolvedValue(null);
    repository.create.mockReturnValue(dto);
    repository.save.mockResolvedValue(fixture);

    await expect(service.create(dto)).resolves.toEqual(fixture);

    expect(governorates.findOne).toHaveBeenCalledWith({
      where: { id: 4 },
    });

    expect(repository.findOne).toHaveBeenCalledWith({
      where: {
        nameAr: dto.nameAr,
        governorateId: 4,
      },
    });

    expect(repository.create).toHaveBeenCalledWith(dto);
    expect(repository.save).toHaveBeenCalledWith(dto);
  });

  it('rejects a duplicate authority', async () => {
    governorates.findOne.mockResolvedValue({ id: 4 });
    repository.findOne.mockResolvedValue(fixture);

    await expect(service.create(dto)).rejects.toMatchObject({
      status: 409,
      message: 'Local authority name "Test Arabic Name" already exists in governorate 4',
    });

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('updates an authority without changing governorate', async () => {
    repository.findOne.mockResolvedValue({ ...fixture });
    repository.save.mockImplementation(async (value) => value);

    await expect(
      service.update(10, { nameEn: 'Updated Authority' }),
    ).resolves.toEqual({
      ...fixture,
      nameEn: 'Updated Authority',
    });

    expect(governorates.findOne).not.toHaveBeenCalled();
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('updates the governorate relationship', async () => {
    repository.findOne.mockResolvedValue({ ...fixture });
    governorates.findOne.mockResolvedValue({ id: 5 });
    repository.save.mockImplementation(async (value) => value);

    await expect(service.update(10, { governorateId: 5 })).resolves.toEqual({
      ...fixture,
      governorateId: 5,
    });

    expect(governorates.findOne).toHaveBeenCalledWith({
      where: { id: 5 },
    });

    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('rejects an update to a missing governorate', async () => {
    repository.findOne.mockResolvedValue({ ...fixture });
    governorates.findOne.mockResolvedValue(null);

    await expect(
      service.update(10, { governorateId: 999 }),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'governorateId does not reference an existing governorate',
        fieldErrors: [
          { field: 'governorateId', message: 'Governorate does not exist' },
        ],
      },
    });

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('rejects updating a missing authority', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(
      service.update(999, { nameEn: 'Updated' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('reports the effective name and scope on a conflicting governorate change', async () => {
    repository.findOne.mockResolvedValue({ ...fixture });
    governorates.findOne.mockResolvedValue({ id: 5 });
    repository.save.mockRejectedValue({ driverError: {
      code: '23505', constraint: 'local_authority_governorate_id_name_ar_key',
    } });
    await expect(service.update(10, { governorateId: 5 })).rejects.toMatchObject({
      status: 409,
      message: 'Local authority name "Test Arabic Name" already exists in governorate 5',
    });
  });

  it('reports a scoped constraint violation after the create lookup', async () => {
    governorates.findOne.mockResolvedValue({ id: 4 });
    repository.findOne.mockResolvedValue(null);
    repository.create.mockReturnValue(dto);
    repository.save.mockRejectedValue({ driverError: {
      code: '23505', constraint: 'local_authority_governorate_id_name_ar_key',
    } });
    await expect(service.create(dto)).rejects.toMatchObject({
      status: 409,
      message: 'Local authority name "Test Arabic Name" already exists in governorate 4',
    });
  });

  it('propagates persistence failures', async () => {
    const error = new Error('Database failure');

    repository.findOne.mockResolvedValue({ ...fixture });
    repository.save.mockRejectedValue(error);

    await expect(service.update(10, { nameEn: 'Updated' })).rejects.toBe(error);
  });
});
