import { DataSource, Repository } from 'typeorm';
import { VillageService } from './village.service';
import { Village } from '../entities/village.entity';
import { Governorate } from '../entities/governorate.entity';
import { LocalAuthority } from '../entities/local-authority.entity';
import { VillageMapper } from '../mappers/village.mapper';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';

describe('VillageService extended coverage', () => {
  const actor = '7';
  const village = {
    id: 1,
    slug: 'test-village',
    nameAr: 'قرية تجريبية',
    nameEn: 'Test Village',
    governorateId: 3,
    localAuthorityId: null,
    version: 2,
    createdAt: new Date(),
    updatedAt: new Date(),
    governorate: { id: 3, nameAr: 'نابلس' },
    localAuthority: null,
  } as unknown as Village;

  const qb = {
    leftJoinAndSelect: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
    update: jest.fn(),
    set: jest.fn(),
    where: jest.fn(),
    execute: jest.fn(),
  };

  const repo = {
    findOne: jest.fn(),
    exists: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const governorates = { findOne: jest.fn() };
  const authorities = { findOne: jest.fn() };
  const audit = { record: jest.fn() };
  const transaction = jest.fn();

  const manager = {
    getRepository: jest.fn(),
  };

  const service = new VillageService(
    { transaction } as unknown as DataSource,
    repo as unknown as Repository<Village>,
    audit as unknown as AuditService,
  );

  const createDto = {
    slug: 'test-village',
    nameAr: 'قرية تجريبية',
    governorateId: 3,
  };

  const updateDto = {
    nameAr: 'قرية معدلة',
    governorateId: 3,
    version: 2,
  };

  beforeEach(() => {
    jest.resetAllMocks();

    transaction.mockImplementation(async (callback) => callback(manager));

    manager.getRepository.mockImplementation((entity) => {
      if (entity === Village) return repo;
      if (entity === Governorate) return governorates;
      if (entity === LocalAuthority) return authorities;
      throw new Error('Unexpected repository');
    });

    for (const method of Object.values(qb)) {
      method.mockReturnValue(qb);
    }

    qb.getManyAndCount.mockResolvedValue([[village], 41]);
    qb.execute.mockResolvedValue({ affected: 1 });

    repo.createQueryBuilder.mockReturnValue(qb);
    repo.findOne.mockResolvedValue(village);
    repo.exists.mockResolvedValue(true);
    repo.create.mockReturnValue(village);
    repo.save.mockResolvedValue(village);

    governorates.findOne.mockResolvedValue({ id: 3 });

    authorities.findOne.mockResolvedValue({
      id: 4,
      governorateId: 3,
    });

    audit.record.mockResolvedValue(undefined);
  });

  it('creates a village without local authority', async () => {
    expect(await service.create(createDto, actor)).toEqual(
      VillageMapper.toResponse(village),
    );

    expect(repo.create).toHaveBeenCalledWith({
      ...createDto,
      nameEn: null,
      localAuthorityId: null,
      createdBy: 7,
    });

    expect(repo.save).toHaveBeenCalledWith(village);
    expect(authorities.findOne).not.toHaveBeenCalled();
  });

  it('records a CREATE audit row in the creating transaction', async () => {
    await service.create(createDto, actor);

    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(manager, {
      action: AuditAction.CREATE,
      entityType: 'Village',
      entityId: '1',
      userId: '7',
      oldValue: null,
      newValue: {
        id: 1,
        slug: 'test-village',
        nameAr: 'قرية تجريبية',
        nameEn: 'Test Village',
        governorateId: 3,
        localAuthorityId: null,
        version: 2,
      },
    });
  });

  it('records an UPDATE audit row with the before and after state', async () => {
    repo.findOne
      .mockReset()
      .mockResolvedValueOnce(village)
      .mockResolvedValueOnce({ ...(village as object), nameAr: 'قرية معدلة', version: 3 });

    await service.update(1, updateDto, actor);

    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(manager, {
      action: AuditAction.UPDATE,
      entityType: 'Village',
      entityId: '1',
      userId: '7',
      oldValue: {
        id: 1,
        slug: 'test-village',
        nameAr: 'قرية تجريبية',
        nameEn: 'Test Village',
        governorateId: 3,
        localAuthorityId: null,
        version: 2,
      },
      newValue: {
        id: 1,
        slug: 'test-village',
        nameAr: 'قرية معدلة',
        nameEn: 'Test Village',
        governorateId: 3,
        localAuthorityId: null,
        version: 3,
      },
    });
  });

  it('writes no UPDATE audit row for a stale version', async () => {
    qb.execute.mockResolvedValue({ affected: 0 });

    await expect(service.update(1, updateDto, actor)).rejects.toMatchObject({
      status: 409,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates a village with a matching local authority', async () => {
    await service.create({
      ...createDto,
      nameEn: 'Test Village',
      localAuthorityId: 4,
    }, actor);

    expect(authorities.findOne).toHaveBeenCalledWith({
      where: { id: 4 },
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        localAuthorityId: 4,
        nameEn: 'Test Village',
      }),
    );
  });

  it('rejects a missing local authority', async () => {
    authorities.findOne.mockResolvedValue(null);

    await expect(
      service.create({
        ...createDto,
        localAuthorityId: 4,
      }, actor),
    ).rejects.toMatchObject({ status: 422 });

    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects an authority from another governorate', async () => {
    authorities.findOne.mockResolvedValue({
      id: 4,
      governorateId: 99,
    });

    await expect(
      service.create({
        ...createDto,
        localAuthorityId: 4,
      }, actor),
    ).rejects.toMatchObject({ status: 422 });

    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects a missing village after creation', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.create(createDto, actor)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('returns a village with its relations', async () => {
    expect(await service.findOne(1)).toEqual(VillageMapper.toResponse(village));

    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      relations: {
        governorate: true,
        localAuthority: true,
      },
    });
  });

  it('rejects an unknown village', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.findOne(99)).rejects.toMatchObject({ status: 404 });
  });

  it('lists villages using standard pagination', async () => {
    const result = await service.findAll({
      page: 1,
      size: 20,
    });

    expect(result).toEqual({
      content: [VillageMapper.toResponse(village)],
      page: 1,
      size: 20,
      totalElements: 41,
      totalPages: 3,
    });

    expect(qb.orderBy).toHaveBeenCalledWith('v.createdAt', 'DESC');

    expect(qb.addOrderBy).toHaveBeenCalledWith('v.id', 'ASC');

    expect(qb.skip).toHaveBeenCalledWith(0);
    expect(qb.take).toHaveBeenCalledWith(20);
  });

  it('applies search, filters, sorting and pagination', async () => {
    const result = await service.findAll({
      search: 'test',
      governorateId: 3,
      localAuthorityId: 4,
      page: 2,
      size: 10,
      sort: 'nameEn,asc',
    });

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('village_name'),
      {
        search: '%test%',
        rejectedStatus: 'REJECTED',
      },
    );

    expect(qb.andWhere).toHaveBeenCalledWith(
      'v.governorateId = :governorateId',
      { governorateId: 3 },
    );

    expect(qb.andWhere).toHaveBeenCalledWith(
      'v.localAuthorityId = :localAuthorityId',
      { localAuthorityId: 4 },
    );

    expect(qb.orderBy).toHaveBeenCalledWith('v.nameEn', 'ASC');

    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(result.totalPages).toBe(5);
  });

  it('uses ascending direction when omitted', async () => {
    await service.findAll({
      page: 1,
      size: 20,
      sort: 'nameAr',
    });

    expect(qb.orderBy).toHaveBeenCalledWith('v.nameAr', 'ASC');
  });

  it.each(['invalid,asc', 'nameAr,invalid', 'nameAr,asc,extra'])(
    'rejects invalid sorting: %s',
    async (sort) => {
      await expect(
        service.findAll({
          page: 1,
          size: 20,
          sort,
        }),
      ).rejects.toMatchObject({ status: 400 });

      expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    },
  );

  it('updates a village using optimistic locking', async () => {
    await service.update(1, {
      ...updateDto,
      nameEn: 'Updated Village',
      localAuthorityId: 4,
    }, actor);

    expect(qb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        nameAr: updateDto.nameAr,
        nameEn: 'Updated Village',
        governorateId: 3,
        localAuthorityId: 4,
        version: expect.any(Function),
        updatedAt: expect.any(Function),
      }),
    );

    expect(qb.where).toHaveBeenCalledWith(
      '"id" = :id AND "version" = :version',
      { id: 1, version: 2 },
    );

    const values = qb.set.mock.calls[0][0];

    expect(values.version()).toBe('"version" + 1');
    expect(values.updatedAt()).toBe('now()');
  });

  it('does not overwrite an omitted English name', async () => {
    await service.update(1, updateDto, actor);

    const values = qb.set.mock.calls[0][0];

    expect(values).not.toHaveProperty('nameEn');
    expect(values.localAuthorityId).toBeNull();
  });

  it('rejects an unknown village during update', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.update(1, updateDto, actor)).rejects.toMatchObject({
      status: 404,
    });

    expect(qb.execute).not.toHaveBeenCalled();
  });

  it('rejects an unknown governorate during update', async () => {
    governorates.findOne.mockResolvedValue(null);

    await expect(service.update(1, updateDto, actor)).rejects.toMatchObject({
      status: 422,
    });

    expect(qb.execute).not.toHaveBeenCalled();
  });

  it('rejects an unknown authority during update', async () => {
    authorities.findOne.mockResolvedValue(null);

    await expect(
      service.update(1, {
        ...updateDto,
        localAuthorityId: 4,
      }, actor),
    ).rejects.toMatchObject({ status: 422 });

    expect(qb.execute).not.toHaveBeenCalled();
  });

  it('detects deletion during a concurrent update', async () => {
    qb.execute.mockResolvedValue({ affected: 0 });
    repo.exists.mockResolvedValue(false);

    await expect(service.update(1, updateDto, actor)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rejects a missing village after update', async () => {
    repo.findOne
      .mockReset()
      .mockResolvedValueOnce(village)
      .mockResolvedValueOnce(null);

    await expect(service.update(1, updateDto, actor)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rejects deletion of an unknown village', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.delete(99, '5')).rejects.toMatchObject({
      status: 404,
    });

    expect(repo.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([true, false])('returns village existence: %s', async (exists) => {
    repo.exists.mockResolvedValue(exists);

    expect(await service.exists(1)).toBe(exists);

    expect(repo.exists).toHaveBeenCalledWith({
      where: { id: 1 },
    });
  });
});
