import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Role } from '../../common/auth/role.enum';
import { DataStatus } from '../../common/verification/data-status.enum';
import { AuditService } from '../../audit/audit.service';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import { LandmarkType } from '../entities/landmark-type.enum';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkService } from './landmark.service';

describe('LandmarkService', () => {
  const manager = { create: jest.fn((_target, fields) => fields), save: jest.fn() };
  const sources = { exists: jest.fn() };
  const audit = { record: jest.fn() };
  const repository = { manager: { transaction: jest.fn(work => work(manager)) }, findOneBy: jest.fn(), findAndCount: jest.fn() };
  const villages = { assertExists: jest.fn() };
  let service: LandmarkService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [LandmarkService, { provide: SourceFacade, useValue: sources }, { provide: AuditService, useValue: audit }, { provide: VillageFacade, useValue: villages }, { provide: getRepositoryToken(Landmark), useValue: repository }],
    }).compile();
    service = module.get(LandmarkService);
  });

  const dto = { name: 'Spring', landmarkType: LandmarkType.SPRING, sourceId: 4 };

  it('saves a pending landmark and audits the mapped result using the same manager', async () => {
    sources.exists.mockResolvedValue(true);
    manager.save.mockImplementation(async fields => ({ ...fields, id: '7', version: 1 }));
    const result = await service.create(2, { ...dto, latitude: 0, longitude: 0.000001 }, '3');
    expect(villages.assertExists).toHaveBeenCalledWith(2);
    expect(sources.exists).toHaveBeenCalledWith(4);
    expect(result).toMatchObject({ ...dto, villageId: 2, id: 7, version: 1, latitude: 0,
      longitude: 0.000001, createdBy: 3, dataStatus: DataStatus.PENDING, description: null,
      verifiedAt: null, verifiedBy: null });
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      action: 'CREATE', entityType: 'Landmark', entityId: '7', userId: '3', newValue: result,
    }));
  });

  it('refuses a missing source before the transaction', async () => {
    sources.exists.mockResolvedValue(false);
    await expect(service.create(2, dto, '3')).rejects.toMatchObject({ status: 422 });
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('propagates audit failure out of the transaction', async () => {
    sources.exists.mockResolvedValue(true);
    manager.save.mockImplementation(async fields => ({ ...fields, id: '7', version: 1 }));
    audit.record.mockRejectedValueOnce(new Error('audit failure'));
    await expect(service.create(2, dto, '3')).rejects.toThrow('audit failure');
  });

  it.each(Object.values(Role))('scopes the lookup for %s', async (role) => {
    repository.findOneBy.mockResolvedValue(null);
    await expect(service.findOne(2, 5, role)).rejects.toMatchObject({ status: 404 });
    expect(repository.findOneBy).toHaveBeenCalledWith(role === Role.VIEWER
      ? { villageId: 2, id: 5, dataStatus: DataStatus.VERIFIED } : { villageId: 2, id: 5 });
  });

  it.each(Object.values(Role))('scopes list results and counts for %s', async role => {
    repository.findAndCount.mockResolvedValue([[], 3]);
    const result = await service.findAll(3, { page: 2, size: 2, sort: 'name,desc', landmarkType: LandmarkType.SPRING }, role);
    expect(villages.assertExists).toHaveBeenCalledWith(3);
    expect(repository.findAndCount).toHaveBeenCalledWith({
      where: { villageId: 3, landmarkType: LandmarkType.SPRING, ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }) },
      order: { name: 'DESC', id: 'ASC' }, skip: 2, take: 2,
    });
    expect(result).toEqual({ content: [], page: 2, size: 2, totalElements: 3, totalPages: 2 });
  });

  it('intersects a viewer status filter with verified-only access', async () => {
    const page = await service.findAll(3, { page: 1, size: 20, dataStatus: DataStatus.REJECTED }, Role.VIEWER);
    expect(villages.assertExists).toHaveBeenCalledWith(3);
    expect(repository.findAndCount).not.toHaveBeenCalled();
    expect(page.totalElements).toBe(0);
  });

  it('maps zero and nullable coordinates independently', async () => {
    repository.findOneBy.mockResolvedValue({
      villageId: 2, id: 5, sourceId: 4, version: 0, createdBy: null, verifiedBy: null,
      latitude: '0.000000', longitude: null,
    });
    expect(await service.findOne(2, 5, Role.ADMIN)).toMatchObject({
      latitude: 0, longitude: null, sourceId: 4, version: 0,
    });
  });
});
