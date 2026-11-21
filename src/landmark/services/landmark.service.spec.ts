import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Role } from '../../common/auth/role.enum';
import { DataStatus } from '../../common/verification/data-status.enum';
import { requestContext } from '../../common/context/request-context';
import { AuditService } from '../../audit/audit.service';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import { LandmarkType } from '../entities/landmark-type.enum';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkService } from './landmark.service';

describe('LandmarkService', () => {
  const updates = {
    findOneBy: jest.fn(), update: jest.fn(), delete: jest.fn(), existsBy: jest.fn(), findOneByOrFail: jest.fn(),
  };
  const manager = { getRepository: () => updates, create: jest.fn((_target, fields) => fields), save: jest.fn() };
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

  const current = {
    ...dto, villageId: 2, id: 7, version: 0, dataStatus: DataStatus.VERIFIED,
    createdBy: 3, createdAt: new Date(0), updatedAt: new Date(0),
    verifiedBy: 4, verifiedAt: new Date(0), description: null, latitude: null, longitude: null,
  };

  it('deletes the expected version and audits the full snapshot using the transaction manager', async () => {
    updates.findOneBy.mockResolvedValueOnce(current);
    updates.delete.mockResolvedValueOnce({ affected: 1 });
    await requestContext.run({ requestId: 'delete-test' }, () => service.delete(2, 7, 0, '5'));

    expect(villages.assertExists).toHaveBeenCalledWith(2);
    expect(updates.delete).toHaveBeenCalledWith({ villageId: 2, id: 7, version: 0 });
    expect(audit.record).toHaveBeenCalledWith(manager, {
      action: 'DELETE', entityType: 'Landmark', entityId: '7', userId: '5',
      requestId: 'delete-test', oldValue: current, newValue: null,
    });
  });

  it.each([[true, 409], [false, 404]] as const)(
    'handles a lost delete race (still exists: %s) without auditing', async (exists, status) => {
      updates.findOneBy.mockResolvedValueOnce(current);
      updates.delete.mockResolvedValueOnce({ affected: 0 });
      updates.existsBy.mockResolvedValueOnce(exists);
      await expect(service.delete(2, 7, 0, '5')).rejects.toMatchObject({ status });
      expect(updates.existsBy).toHaveBeenCalledWith({ villageId: 2, id: 7 });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('skips the delete transaction when the village is missing', async () => {
    const error = new Error('Village not found');
    villages.assertExists.mockRejectedValueOnce(error);
    await expect(service.delete(2, 7, 0, '5')).rejects.toBe(error);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([[null, 404], [current, 409]] as const)(
    'rejects an absent or stale scoped landmark before deleting (%#)', async (found, status) => {
      updates.findOneBy.mockResolvedValueOnce(found);
      await expect(service.delete(2, 7, 1, '5')).rejects.toMatchObject({ status });
      expect(updates.findOneBy).toHaveBeenCalledWith({ villageId: 2, id: 7 });
      expect(updates.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('rejects an oversized delete request ID before opening a transaction', async () => {
    const result = requestContext.run({ requestId: 'x'.repeat(65) }, () => service.delete(2, 7, 0, '5'));
    await expect(result).rejects.toMatchObject({ status: 400 });
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('propagates a delete audit failure out of the transaction', async () => {
    updates.findOneBy.mockResolvedValueOnce(current);
    updates.delete.mockResolvedValueOnce({ affected: 1 });
    audit.record.mockRejectedValueOnce(new Error('audit failure'));
    await expect(service.delete(2, 7, 0, '5')).rejects.toThrow('audit failure');
  });

  it.each([DataStatus.VERIFIED, DataStatus.DISPUTED, DataStatus.REJECTED])(
    'versions and audits an identical replacement of a %s landmark', async dataStatus => {
      const before = { ...current, dataStatus };
      const review = dataStatus === DataStatus.VERIFIED
        ? { dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null } : {};
      const after = { ...before, ...review, version: 1, updatedAt: new Date(1) };
      sources.exists.mockResolvedValue(true);
      updates.findOneBy.mockResolvedValue(before);
      updates.update.mockResolvedValue({ affected: 1 });
      updates.findOneByOrFail.mockResolvedValue(after);

      expect(await service.update(2, 7, { ...dto, version: 0 }, '5')).toEqual(after);
      expect(updates.update).toHaveBeenCalledWith({ villageId: 2, id: 7, version: 0 }, {
        ...dto, ...review, description: null, latitude: null, longitude: null,
        version: 1, updatedAt: expect.any(Function),
      });
      expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({
        action: 'UPDATE', entityType: 'Landmark', entityId: '7', userId: '5',
        oldValue: before, newValue: after,
      }));
    },
  );

  it('returns 409 without auditing when another writer wins the version check', async () => {
    sources.exists.mockResolvedValue(true);
    updates.findOneBy.mockResolvedValue(current);
    updates.update.mockResolvedValue({ affected: 0 });
    updates.existsBy.mockResolvedValue(true);
    await expect(service.update(2, 7, { ...dto, version: 0 }, '5')).rejects.toMatchObject({ status: 409 });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses a version increment outside the safe integer range', async () => {
    updates.findOneBy.mockResolvedValueOnce({ ...current, version: Number.MAX_SAFE_INTEGER });
    await expect(service.update(2, 7, { ...dto, version: Number.MAX_SAFE_INTEGER }, '5'))
      .rejects.toMatchObject({ status: 409 });
    expect(updates.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('reports a landmark removed between the read and write', async () => {
    sources.exists.mockResolvedValueOnce(true);
    updates.findOneBy.mockResolvedValueOnce(current);
    updates.update.mockResolvedValueOnce({ affected: 0 });
    updates.existsBy.mockResolvedValueOnce(false);
    await expect(service.update(2, 7, { ...dto, version: 0 }, '5')).rejects.toMatchObject({ status: 404 });
    expect(updates.existsBy).toHaveBeenCalledWith({ villageId: 2, id: 7 });
    expect(audit.record).not.toHaveBeenCalled();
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
