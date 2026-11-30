import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { requestContext } from '../common/context/request-context';
import { VillageFacade } from '../village/facades/village.facade';
import { ListEconomicActivitiesQueryDto } from './dto/list-economic-activities-query.dto';
import { EconomicActivityService } from './economic-activity.service';
import { EconomicActivity, EconomicActivityCategory } from './entities/economic-activity.entity';

describe('EconomicActivityService detail', () => {
  const findAndCount = jest.fn();
  const auditRecord = jest.fn();
  const save = jest.fn();
  const runner = {
    manager: { getRepository: jest.fn() }, startTransaction: jest.fn(), commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(), release: jest.fn(),
  };
  const dataSource = new DataSource({ type: 'postgres' });
  const findOneBy = jest.fn();
  const assertExists = jest.fn();
  let service: EconomicActivityService;
  const date = new Date('2026-01-15T12:00:00Z');
  const row = { id: 5, villageId: 3, category: EconomicActivityCategory.CROP, name: 'Olives',
    description: null, createdBy: null, createdAt: date, updatedAt: date, version: 0 };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [EconomicActivityService,
        { provide: getRepositoryToken(EconomicActivity), useValue: { findOneBy, findAndCount, manager: dataSource.manager } },
        { provide: AuditService, useValue: { record: auditRecord } },
        { provide: VillageFacade, useValue: { assertExists } }],
    }).compile();
    service = module.get(EconomicActivityService);
  });
  beforeEach(() => { jest.resetAllMocks(); });

  it.each(Object.values(EconomicActivityCategory))('maps %s and omits internal relations', async category => {
    findOneBy.mockResolvedValue({ ...row, category, village: {}, creator: {} });
    expect(await service.findOne(3, 5)).toEqual({ ...row, category });
    expect(assertExists).toHaveBeenCalledWith(3);
    expect(findOneBy).toHaveBeenCalledWith({ villageId: 3, id: 5 });
  });

  describe('creation', () => {
    const dto = { category: EconomicActivityCategory.CROP, name: 'Olives' };

    beforeEach(() => {
      jest.spyOn(dataSource, 'createQueryRunner').mockReturnValue(runner as unknown as ReturnType<DataSource['createQueryRunner']>);
      runner.manager.getRepository.mockReturnValue({ create: (input: Partial<EconomicActivity>) => input, save });
      save.mockResolvedValue({ ...row, id: '5', version: '0', createdBy: 42 });
    });

    it.each(Object.values(EconomicActivityCategory))('inserts %s and audits the mapped result on the transaction manager', async category => {
      save.mockResolvedValueOnce({ ...row, category, id: '5', version: '0', createdBy: 42 });
      const activity = await requestContext.run({ requestId: 'trace' }, () => service.create(3, { ...dto, category }, '42'));
      expect(save).toHaveBeenCalledWith({ villageId: 3, category, name: 'Olives', description: null, createdBy: 42 });
      expect(runner.manager.getRepository).toHaveBeenCalledWith(EconomicActivity);
      expect(activity).toEqual({ ...row, category, createdBy: 42 });
      expect(auditRecord).toHaveBeenCalledWith(runner.manager, {
        userId: '42', entityType: 'EconomicActivity', entityId: '5', action: 'CREATE',
        oldValue: null, newValue: activity, requestId: 'trace',
      });
      expect(runner.commitTransaction).toHaveBeenCalledTimes(1);
    });

    it('rolls back after an audit insert failure', async () => {
      auditRecord.mockRejectedValueOnce(new Error('audit insert failed'));
      await expect(service.create(3, dto, '42')).rejects.toThrow('audit insert failed');
      expect(save).toHaveBeenCalledTimes(1);
      expect(runner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(runner.commitTransaction).not.toHaveBeenCalled();
      expect(runner.release).toHaveBeenCalled();
    });

    it('rolls back an unrepresentable generated ID before recording an audit', async () => {
      save.mockResolvedValueOnce({ ...row, id: '9007199254740993' });
      await expect(service.create(3, dto, '42')).rejects.toMatchObject({ status: 500 });
      expect(runner.rollbackTransaction).toHaveBeenCalled();
      expect(auditRecord).not.toHaveBeenCalled();
    });

    it('rejects oversized request IDs before starting the transaction', async () => {
      await expect(requestContext.run({ requestId: 'x'.repeat(65) }, () => service.create(3, dto, '42')))
        .rejects.toMatchObject({ status: 400 });
      expect(runner.startTransaction).not.toHaveBeenCalled();
    });
  });

  describe('versioned writes', () => {
    const before = { ...row, description: 'Original', createdBy: 9 };
    const dto = { category: EconomicActivityCategory.OTHER, name: 'New', version: 0 };
    const after = { ...before, ...dto, version: 1, description: null, updatedAt: new Date(date.getTime() + 1000) };
    const repo = { findOne: jest.fn(), update: jest.fn(), delete: jest.fn(), findOneByOrFail: jest.fn() };
    const replace = () => service.replace(3, 5, dto, '42');
    const remove = () => service.remove(3, 5, 0, '42');

    beforeEach(() => {
      jest.spyOn(dataSource, 'createQueryRunner').mockReturnValue(runner as unknown as ReturnType<DataSource['createQueryRunner']>);
      runner.manager.getRepository.mockReturnValue(repo);
      repo.findOne.mockResolvedValue(before);
      repo.findOneByOrFail.mockResolvedValue(after);
      repo.update.mockResolvedValue({ affected: 1 });
      repo.delete.mockResolvedValue({ affected: 1 });
    });

    it('replaces only editable fields, increments once and audits the reloaded row', async () => {
      expect(await requestContext.run({ requestId: 'edit' }, replace)).toEqual(after);
      expect(repo.update).toHaveBeenCalledWith({ villageId: 3, id: 5, version: 0 },
        { name: 'New', category: 'OTHER', description: null, version: 1 });
      expect(auditRecord).toHaveBeenCalledWith(runner.manager, { userId: '42', entityType: 'EconomicActivity',
        entityId: '5', action: 'UPDATE', oldValue: before, newValue: after, requestId: 'edit' });
    });
    it('deletes only the versioned child and audits its previous value', async () => {
      await requestContext.run({ requestId: 'remove' }, remove);
      expect(repo.delete).toHaveBeenCalledWith({ villageId: 3, id: 5, version: 0 });
      expect(auditRecord).toHaveBeenCalledWith(runner.manager, { userId: '42', entityType: 'EconomicActivity',
        entityId: '5', action: 'DELETE', oldValue: before, newValue: null, requestId: 'remove' });
      expect(runner.manager.getRepository.mock.calls).toEqual([[EconomicActivity]]);
    });
    it('returns the exact current state on a version-matched no-op', async () => {
      expect(await service.replace(3, 5, before, '42')).toEqual(before);
      expect(repo.update).not.toHaveBeenCalled();
      expect(auditRecord).not.toHaveBeenCalled();
    });
    it('rejects a stale identical replacement', async () => {
      await expect(service.replace(3, 5, { ...before, version: 1 }, '42')).rejects.toMatchObject({ status: 409, message: 'Economic activity was modified; reload and retry' });
      expect(repo.update).not.toHaveBeenCalled();
      expect(auditRecord).not.toHaveBeenCalled();
    });
    it('prevents version overflow on a changed record', async () => {
      repo.findOne.mockResolvedValue({ ...row, version: Number.MAX_SAFE_INTEGER });
      await expect(service.replace(3, 5, { ...dto, version: Number.MAX_SAFE_INTEGER }, '42')).rejects.toMatchObject({ status: 409 });
      expect(repo.update).not.toHaveBeenCalled();
    });
    describe.each([['PUT', replace], ['DELETE', remove]] as const)('%s transaction', (_method, write) => {
      it('locks only the requested village/activity and rejects a missing row', async () => {
        repo.findOne.mockResolvedValue(null);
        await expect(write()).rejects.toMatchObject({ status: 404 });
        expect(repo.findOne).toHaveBeenCalledWith({ where: { villageId: 3, id: 5 }, lock: { mode: 'pessimistic_write' } });
        expect(auditRecord).not.toHaveBeenCalled();
      });
      it('rejects a competing mutation if the conditional write affects zero rows', async () => {
        repo.update.mockResolvedValue({ affected: 0 });
        repo.delete.mockResolvedValue({ affected: 0 });
        await expect(write()).rejects.toMatchObject({ status: 409, message: 'Economic activity was modified; reload and retry' });
        expect(auditRecord).not.toHaveBeenCalled();
        expect(runner.commitTransaction).not.toHaveBeenCalled();
      });
      it('rolls back the successful mutation when audit insertion fails', async () => {
        auditRecord.mockRejectedValue(new Error('audit failed'));
        await expect(write()).rejects.toThrow('audit failed');
        expect(runner.rollbackTransaction).toHaveBeenCalledTimes(1);
        expect(runner.commitTransaction).not.toHaveBeenCalled();
        expect(runner.release).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('listing', () => {
    const defaults = new ListEconomicActivitiesQueryDto();

    it.each(Object.values(EconomicActivityCategory))('applies %s to both the page and count', async category => {
      findAndCount.mockResolvedValue([[{ ...row, category, creator: {} }], 3]);
      expect(await service.findAll(3, { ...defaults, category, page: 2, size: 2 })).toEqual({
        content: [{ ...row, category }], page: 2, size: 2, totalElements: 3, totalPages: 2,
      });
      expect(findAndCount).toHaveBeenCalledWith({ where: { villageId: 3, category },
        skip: 2, take: 2, order: { id: 'ASC' } });
    });

    it.each(['id,asc', 'id,desc', 'name,asc', 'name,desc', 'createdAt,asc', 'createdAt,desc'] as const)(
      'sets deterministic database ordering for %s', async sort => {
        findAndCount.mockResolvedValue([[], 0]);
        await service.findAll(7, { ...defaults, sort });
        const [field, dir] = sort.split(',');
        const first = [field, dir.toUpperCase()];
        expect(Object.entries(findAndCount.mock.calls[0][0].order))
          .toEqual(field === 'id' ? [first] : [first, ['id', 'ASC']]);
      });

    it('skips the activity query for a missing village', async () => {
      assertExists.mockRejectedValue(new NotFoundException());
      await expect(service.findAll(8, defaults)).rejects.toMatchObject({ status: 404 });
      expect(findAndCount).not.toHaveBeenCalled();
    });
  });

  it('checks the village before querying activities', async () => {
    assertExists.mockRejectedValue(new NotFoundException('Village not found'));
    await expect(service.findOne(2, 5)).rejects.toThrow('Village not found');
    expect(findOneBy).not.toHaveBeenCalled();
  });

  it('returns 404 when the scoped repository query has no match', async () => {
    findOneBy.mockResolvedValue(null);
    await expect(service.findOne(3, 99)).rejects.toMatchObject({ status: 404 });
  });

  it('maps maximum-safe BIGINT strings to exact numbers', async () => {
    const max = Number.MAX_SAFE_INTEGER;
    const values = { id: max, villageId: max, createdBy: max, version: max };
    findOneBy.mockResolvedValue({ ...row, ...Object.fromEntries(Object.keys(values).map(key => [key, String(max)])) });
    expect(await service.findOne(max, max)).toEqual({ ...row, ...values });
  });

  it.each(['id', 'villageId', 'createdBy', 'version'])('rejects unrepresentable stored %s', async key => {
    findOneBy.mockResolvedValue({ ...row, [key]: '9007199254740993' });
    await expect(service.findOne(3, 5)).rejects.toMatchObject({ status: 500 });
  });
});
