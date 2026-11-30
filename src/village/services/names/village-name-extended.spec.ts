import { DataSource, Repository } from 'typeorm';
import { VillageNameService } from './village-name.service';
import { VillageName } from '../../entities/names/village-name.entity';
import { Village } from '../../entities/village.entity';
import { NameType } from '../../entities/names/name-type.enum';
import { SourceFacade } from '../../../source/facades/source.facade';
import { AuditService } from '../../../audit/audit.service';
import { AuditAction } from '../../../audit/entities/audit-log.entity';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { requestContext } from '../../../common/context/request-context';
import { VillageNameMapper } from '../../mappers/names/village-name.mapper';

describe('VillageNameService extended coverage', () => {
  const actor = '9007199254740993';

  const fixture = {
    id: 7,
    villageId: '2',
    name: 'Beit Wazan',
    language: 'en',
    nameType: 'OFFICIAL' as NameType,
    periodFrom: 1900,
    periodTo: 2000,
    sourceId: '12',
    dataStatus: DataStatus.PENDING,
    createdBy: actor,
    createdAt: new Date('2026-01-01T10:00:00Z'),
    updatedAt: new Date('2026-01-02T10:00:00Z'),
    verifiedBy: null,
    verifiedAt: null,
    version: 3,
  } as VillageName;

  const dto = {
    name: 'Beit Wazan',
    nameType: 'OFFICIAL' as NameType,
    sourceId: 12,
  };

  const qb = {
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
    update: jest.fn(),
    set: jest.fn(),
    execute: jest.fn(),
  };

  const names = {
    exists: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const villages = {
    exists: jest.fn(),
    findOne: jest.fn(),
  };

  const source = { exists: jest.fn() };
  const audit = { record: jest.fn() };
  const transaction = jest.fn();

  const manager = {
    getRepository: jest.fn(),
  };

  const service = new VillageNameService(
    { transaction } as unknown as DataSource,
    source as unknown as SourceFacade,
    audit as unknown as AuditService,
    names as unknown as Repository<VillageName>,
    villages as unknown as Repository<Village>,
  );

  beforeEach(() => {
    jest.resetAllMocks();

    transaction.mockImplementation(async (callback) => callback(manager));

    manager.getRepository.mockImplementation((entity) => {
      if (entity === VillageName) return names;
      if (entity === Village) return villages;
      throw new Error('Unexpected repository');
    });

    for (const method of Object.values(qb)) {
      method.mockReturnValue(qb);
    }

    qb.getManyAndCount.mockResolvedValue([[fixture], 41]);
    qb.execute.mockResolvedValue({ affected: 1 });

    names.createQueryBuilder.mockReturnValue(qb);
    names.exists.mockResolvedValue(false);
    names.findOne.mockResolvedValue(fixture);
    names.create.mockReturnValue(fixture);
    names.save.mockResolvedValue(fixture);

    villages.exists.mockResolvedValue(true);
    villages.findOne.mockResolvedValue({ id: 2 });

    source.exists.mockResolvedValue(true);
    audit.record.mockResolvedValue(undefined);
  });

  it('creates a name with safe default values', async () => {
    const result = await service.create(2, dto, actor);

    expect(names.create).toHaveBeenCalledWith({
      villageId: '2',
      name: dto.name,
      language: 'ar',
      nameType: dto.nameType,
      periodFrom: null,
      periodTo: null,
      sourceId: '12',
      dataStatus: DataStatus.PENDING,
      createdBy: actor,
      verifiedBy: null,
      verifiedAt: null,
    });

    expect(names.save).toHaveBeenCalledWith(fixture);

    expect(result).toEqual(VillageNameMapper.toResponse(fixture));
  });

  it('creates a name with explicit language and periods', async () => {
    await service.create(
      2,
      {
        ...dto,
        language: 'en',
        periodFrom: 1900,
        periodTo: 2000,
      },
      actor,
    );

    expect(names.create).toHaveBeenCalledWith(
      expect.objectContaining({
        language: 'en',
        periodFrom: 1900,
        periodTo: 2000,
      }),
    );
  });

  it('records CREATE audit with request correlation', async () => {
    await requestContext.run({ requestId: 'create-name-test' }, () =>
      service.create(2, dto, actor),
    );

    expect(audit.record).toHaveBeenCalledTimes(1);

    expect(audit.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: AuditAction.CREATE,
        entityType: 'VillageName',
        entityId: '7',
        userId: actor,
        requestId: 'create-name-test',
        newValue: VillageNameMapper.toResponse(fixture),
      }),
    );
  });

  it('rejects invalid historical periods before transaction', async () => {
    await expect(
      service.create(
        2,
        {
          ...dto,
          periodFrom: 2000,
          periodTo: 1900,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 422 });

    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects creation for an unknown village', async () => {
    villages.findOne.mockResolvedValue(null);

    await expect(service.create(2, dto, actor)).rejects.toMatchObject({
      status: 404,
    });

    expect(names.save).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects creation with an unknown source', async () => {
    source.exists.mockResolvedValue(false);

    await expect(service.create(2, dto, actor)).rejects.toMatchObject({
      status: 422,
    });

    expect(source.exists).toHaveBeenCalledWith(12);
    expect(names.save).not.toHaveBeenCalled();
  });

  it('rejects duplicate names of the same type', async () => {
    names.exists.mockResolvedValue(true);

    await expect(service.create(2, dto, actor)).rejects.toMatchObject({
      status: 409,
    });

    expect(names.exists).toHaveBeenCalledWith({
      where: {
        villageId: '2',
        name: dto.name,
        nameType: dto.nameType,
      },
    });

    expect(names.save).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('propagates audit failure during creation', async () => {
    const error = new Error('Synthetic audit failure');

    audit.record.mockRejectedValue(error);

    await expect(service.create(2, dto, actor)).rejects.toBe(error);
  });

  it('lists names with standard pagination', async () => {
    const result = await service.findAll(2, {
      page: 1,
      size: 20,
    });

    expect(result).toEqual({
      content: [VillageNameMapper.toResponse(fixture)],
      page: 1,
      size: 20,
      totalElements: 41,
      totalPages: 3,
    });

    expect(qb.where).toHaveBeenCalledWith('name.villageId = :villageId', {
      villageId: '2',
    });

    expect(qb.orderBy).toHaveBeenCalledWith('name.id', 'ASC');

    expect(qb.skip).toHaveBeenCalledWith(0);
    expect(qb.take).toHaveBeenCalledWith(20);
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('filters names by type and verification status', async () => {
    const result = await service.findAll(
      2,
      { page: 2, size: 10 },
      dto.nameType,
      DataStatus.PENDING,
    );

    expect(qb.andWhere).toHaveBeenCalledWith('name.nameType = :nameType', {
      nameType: dto.nameType,
    });

    expect(qb.andWhere).toHaveBeenCalledWith('name.dataStatus = :dataStatus', {
      dataStatus: DataStatus.PENDING,
    });

    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(result.totalPages).toBe(5);
  });

  it('returns an empty page when no names exist', async () => {
    qb.getManyAndCount.mockResolvedValue([[], 0]);

    const result = await service.findAll(2, {
      page: 1,
      size: 20,
    });

    expect(result.content).toEqual([]);
    expect(result.totalElements).toBe(0);
    expect(result.totalPages).toBe(0);
  });

  it('rejects listing names for an unknown village', async () => {
    villages.exists.mockResolvedValue(false);

    await expect(
      service.findAll(2, { page: 1, size: 20 }),
    ).rejects.toMatchObject({ status: 404 });

    expect(names.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('updates all supplied fields using optimistic locking', async () => {
    const updated = {
      ...fixture,
      name: 'Updated Name',
      language: 'ar',
      periodFrom: 1910,
      periodTo: 2010,
      sourceId: '13',
      version: 4,
    };

    names.findOne
      .mockReset()
      .mockResolvedValueOnce(fixture)
      .mockResolvedValueOnce(updated);

    const result = await service.update(
      2,
      7,
      {
        version: 3,
        name: 'Updated Name',
        language: 'ar',
        nameType: dto.nameType,
        periodFrom: 1910,
        periodTo: 2010,
        sourceId: 13,
      },
      actor,
    );

    expect(source.exists).toHaveBeenCalledWith(13);

    expect(qb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Updated Name',
        language: 'ar',
        nameType: dto.nameType,
        periodFrom: 1910,
        periodTo: 2010,
        sourceId: '13',
        version: expect.any(Function),
        updatedAt: expect.any(Function),
      }),
    );

    expect(qb.where).toHaveBeenCalledWith(
      '"id" = :nameId AND "village_id" = :villageId AND "version" = :version',
      {
        nameId: 7,
        villageId: '2',
        version: 3,
      },
    );

    const values = qb.set.mock.calls[0][0];

    expect(values.version()).toBe('"version" + 1');
    expect(values.updatedAt()).toBe('now()');

    expect(result).toEqual(VillageNameMapper.toResponse(updated));
  });

  it('preserves fields omitted from a partial update', async () => {
    await service.update(
      2,
      7,
      {
        version: 3,
        name: 'Updated Name',
      },
      actor,
    );

    const values = qb.set.mock.calls[0][0];

    expect(values.name).toBe('Updated Name');
    expect(values).not.toHaveProperty('language');
    expect(values).not.toHaveProperty('nameType');
    expect(values).not.toHaveProperty('periodFrom');
    expect(values).not.toHaveProperty('periodTo');
    expect(values).not.toHaveProperty('sourceId');
    expect(values).not.toHaveProperty('dataStatus');

    expect(source.exists).not.toHaveBeenCalled();
  });

  it('resets verification when a verified name is edited', async () => {
    const verified = {
      ...fixture,
      dataStatus: DataStatus.VERIFIED,
      verifiedBy: '9',
      verifiedAt: new Date(),
    };

    names.findOne
      .mockReset()
      .mockResolvedValueOnce(verified)
      .mockResolvedValueOnce({
        ...fixture,
        version: 4,
      });

    await service.update(
      2,
      7,
      {
        version: 3,
        name: 'Corrected Name',
      },
      actor,
    );

    expect(qb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        dataStatus: DataStatus.PENDING,
        verifiedBy: null,
        verifiedAt: null,
      }),
    );
  });

  it('allows explicit clearing of historical periods', async () => {
    await service.update(
      2,
      7,
      {
        version: 3,
        periodFrom: null,
        periodTo: null,
      },
      actor,
    );

    expect(qb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        periodFrom: null,
        periodTo: null,
      }),
    );
  });

  it('rejects a missing name during update', async () => {
    names.findOne.mockResolvedValue(null);

    await expect(
      service.update(
        2,
        7,
        {
          version: 3,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 404 });

    expect(qb.execute).not.toHaveBeenCalled();
  });

  it.each([
    { periodFrom: 2100 },
    { periodTo: 1800 },
    { periodFrom: 2000, periodTo: 1900 },
  ])('rejects inconsistent effective periods %j', async (periods) => {
    await expect(
      service.update(
        2,
        7,
        {
          version: 3,
          ...periods,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 422 });

    expect(qb.execute).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects an unknown replacement source', async () => {
    source.exists.mockResolvedValue(false);

    await expect(
      service.update(
        2,
        7,
        {
          version: 3,
          sourceId: 99,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 422 });

    expect(qb.execute).not.toHaveBeenCalled();
  });

  it('rejects a stale version during update', async () => {
    qb.execute.mockResolvedValue({ affected: 0 });

    await expect(
      service.update(
        2,
        7,
        {
          version: 2,
          name: 'Updated Name',
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });

    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a name missing after update', async () => {
    names.findOne
      .mockReset()
      .mockResolvedValueOnce(fixture)
      .mockResolvedValueOnce(null);

    await expect(
      service.update(
        2,
        7,
        {
          version: 3,
          name: 'Updated Name',
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 404 });

    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records old and new values in UPDATE audit', async () => {
    const updated = {
      ...fixture,
      name: 'Updated Name',
      version: 4,
    };

    names.findOne
      .mockReset()
      .mockResolvedValueOnce(fixture)
      .mockResolvedValueOnce(updated);

    await requestContext.run({ requestId: 'update-name-test' }, () =>
      service.update(
        2,
        7,
        {
          version: 3,
          name: 'Updated Name',
        },
        actor,
      ),
    );

    expect(audit.record).toHaveBeenCalledTimes(1);

    expect(audit.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: AuditAction.UPDATE,
        entityType: 'VillageName',
        entityId: '7',
        userId: actor,
        requestId: 'update-name-test',
        oldValue: VillageNameMapper.toResponse(fixture),
        newValue: VillageNameMapper.toResponse(updated),
      }),
    );
  });

  it('propagates audit failure during update', async () => {
    const error = new Error('Synthetic audit failure');

    audit.record.mockRejectedValue(error);

    await expect(
      service.update(
        2,
        7,
        {
          version: 3,
          name: 'Updated Name',
        },
        actor,
      ),
    ).rejects.toBe(error);
  });
});
