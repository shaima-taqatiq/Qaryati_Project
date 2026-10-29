import { AuditAction } from '../../audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationService } from './population.service';

const ACTOR = '7';
const YEAR = 2020;

const record = (overrides: Partial<PopulationRecord> = {}): PopulationRecord =>
  ({
    id: 1,
    villageId: '1',
    populationValue: 1000,
    referenceYear: YEAR,
    referenceDate: null,
    sourceId: '10',
    note: null,
    dataStatus: DataStatus.PENDING,
    createdBy: ACTOR,
    verifiedBy: null,
    verifiedAt: null,
    version: 1,
    ...overrides,
  }) as PopulationRecord;

describe('PopulationService', () => {
  let service: PopulationService;
  let manager: { getRepository: jest.Mock; query: jest.Mock };
  let repo: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  let dataSource: { transaction: jest.Mock };
  let audit: { record: jest.Mock };
  let sourceFacade: { exists: jest.Mock };
  let villageFacade: { assertExists: jest.Mock };

  beforeEach(() => {
    repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((v) => v),
      save: jest.fn().mockImplementation(async (v) => ({ ...v, id: 99 })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    manager = {
      getRepository: jest.fn().mockReturnValue(repo),
      query: jest.fn().mockResolvedValue([]),
    };
    dataSource = {
      transaction: jest.fn().mockImplementation((cb) => cb(manager)),
    };
    audit = { record: jest.fn().mockResolvedValue({}) };
    sourceFacade = { exists: jest.fn().mockResolvedValue(true) };
    villageFacade = { assertExists: jest.fn().mockResolvedValue(undefined) };

    service = new PopulationService(
      dataSource as never,
      repo as never,
      audit as never,
      sourceFacade as never,
      villageFacade as never,
    );
  });

  const createDto = (over: Record<string, unknown> = {}) => ({
    populationValue: 1000,
    referenceYear: YEAR,
    sourceId: 10,
    ...over,
  });

  describe('create', () => {
    it('rule 1: rejects a missing source', async () => {
      await expect(
        service.create(1, createDto({ sourceId: undefined }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rule 1: rejects a source that does not exist', async () => {
      sourceFacade.exists.mockResolvedValue(false);

      await expect(
        service.create(1, createDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rule 2: rejects the same village + year + source with 409', async () => {
      repo.find.mockResolvedValue([record({ sourceId: '10' })]);

      await expect(
        service.create(1, createDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rule 3: keeps both and marks both DISPUTED in one transaction', async () => {
      const existing = record({ id: 5, sourceId: '11', populationValue: 900 });
      repo.find.mockResolvedValue([existing]);

      const result = await service.create(
        1,
        createDto({ populationValue: 1000 }) as never,
        ACTOR,
      );

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(result.dataStatus).toBe(DataStatus.DISPUTED);
      expect(repo.update).toHaveBeenCalledWith(
        [5],
        expect.objectContaining({ dataStatus: DataStatus.DISPUTED }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ entityId: '5', action: AuditAction.UPDATE }),
      );
    });

    it('rule 3: a conflicting VERIFIED record stays VERIFIED; only the new one is DISPUTED', async () => {
      repo.find.mockResolvedValue([
        record({
          id: 5,
          sourceId: '11',
          populationValue: 900,
          dataStatus: DataStatus.VERIFIED,
          verifiedBy: '3',
          verifiedAt: new Date(),
        }),
      ]);

      const result = await service.create(1, createDto() as never, ACTOR);

      expect(result.dataStatus).toBe(DataStatus.DISPUTED);
      expect(repo.update).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledTimes(1);
    });

    it('rule 3: with VERIFIED and PENDING conflicts, only the PENDING one is flipped', async () => {
      repo.find.mockResolvedValue([
        record({
          id: 5,
          sourceId: '11',
          populationValue: 900,
          dataStatus: DataStatus.VERIFIED,
        }),
        record({ id: 6, sourceId: '12', populationValue: 800 }),
      ]);

      const result = await service.create(1, createDto() as never, ACTOR);

      expect(result.dataStatus).toBe(DataStatus.DISPUTED);
      expect(repo.update).toHaveBeenCalledTimes(1);
      expect(repo.update).toHaveBeenCalledWith(
        [6],
        expect.objectContaining({ dataStatus: DataStatus.DISPUTED }),
      );
    });

    it('takes the village+year advisory lock before the duplicate/dispute checks', async () => {
      await service.create(1, createDto() as never, ACTOR);

      expect(manager.query).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1, $2)',
        [1, YEAR],
      );
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
        repo.find.mock.invocationCallOrder[0],
      );
    });

    it('rule 3: same value from another source stays PENDING', async () => {
      repo.find.mockResolvedValue([
        record({ id: 5, sourceId: '11', populationValue: 1000 }),
      ]);

      const result = await service.create(1, createDto() as never, ACTOR);

      expect(result.dataStatus).toBe(DataStatus.PENDING);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('rule 5: rejects years outside 1800..current year', async () => {
      const next = new Date().getFullYear() + 1;

      await expect(
        service.create(1, createDto({ referenceYear: 1799 }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      await expect(
        service.create(1, createDto({ referenceYear: next }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rule 7: audits the create in the same transaction', async () => {
      await service.create(1, createDto() as never, ACTOR);

      expect(audit.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'PopulationRecord',
          entityId: '99',
          action: AuditAction.CREATE,
          oldValue: null,
        }),
      );
    });
  });

  describe('update', () => {
    const updateDto = (over: Record<string, unknown> = {}) => ({
      version: 1,
      populationValue: 1200,
      ...over,
    });

    it('returns 404 for an unknown record', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.update(1, 1, updateDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('rule 4: VERIFIED records cannot be edited', async () => {
      repo.findOne.mockResolvedValue(
        record({ dataStatus: DataStatus.VERIFIED }),
      );

      await expect(
        service.update(1, 1, updateDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('rule 6: a stale version returns 409', async () => {
      repo.findOne.mockResolvedValue(record({ version: 3 }));

      await expect(
        service.update(1, 1, updateDto({ version: 1 }) as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('rule 6: losing the race on the conditional update returns 409', async () => {
      repo.findOne.mockResolvedValue(record());
      repo.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.update(1, 1, updateDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('rule 1: refuses to clear the source', async () => {
      repo.findOne.mockResolvedValue(record());

      await expect(
        service.update(1, 1, updateDto({ sourceId: null }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rule 5: rejects an out-of-range year', async () => {
      repo.findOne.mockResolvedValue(record());

      await expect(
        service.update(
          1,
          1,
          updateDto({ referenceYear: 1700 }) as never,
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rule 2: moving onto an existing year + source returns 409', async () => {
      repo.findOne.mockResolvedValue(record({ id: 1, sourceId: '10' }));
      repo.find.mockResolvedValue([
        record({ id: 1, sourceId: '10' }),
        record({ id: 2, sourceId: '11', referenceYear: 2021 }),
      ]);

      await expect(
        service.update(
          1,
          1,
          updateDto({ sourceId: 11, referenceYear: 2021 }) as never,
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rule 3: a differing value from another source disputes both', async () => {
      repo.findOne.mockResolvedValue(record({ id: 1, sourceId: '10' }));
      repo.find.mockResolvedValue([
        record({ id: 2, sourceId: '11', populationValue: 900 }),
      ]);

      await service.update(1, 1, updateDto() as never, ACTOR);

      expect(repo.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, version: 1 }),
        expect.objectContaining({ dataStatus: DataStatus.DISPUTED }),
      );
      expect(repo.update).toHaveBeenCalledWith(
        [2],
        expect.objectContaining({ dataStatus: DataStatus.DISPUTED }),
      );
    });

    it('rule 3: a conflicting VERIFIED record stays VERIFIED; only the edited one is DISPUTED', async () => {
      repo.findOne.mockResolvedValue(record({ id: 1, sourceId: '10' }));
      repo.find.mockResolvedValue([
        record({
          id: 2,
          sourceId: '11',
          populationValue: 900,
          dataStatus: DataStatus.VERIFIED,
        }),
      ]);

      await service.update(1, 1, updateDto() as never, ACTOR);

      expect(repo.update).toHaveBeenCalledTimes(1);
      expect(repo.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, version: 1 }),
        expect.objectContaining({ dataStatus: DataStatus.DISPUTED }),
      );
    });

    it('takes the advisory lock for the target year before the checks', async () => {
      repo.findOne.mockResolvedValue(record());

      await service.update(
        1,
        1,
        updateDto({ referenceYear: 2021 }) as never,
        ACTOR,
      );

      expect(manager.query).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1, $2)',
        [1, 2021],
      );
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
        repo.find.mock.invocationCallOrder[0],
      );
    });

    it('rule 7: audits the update with old and new values', async () => {
      repo.findOne.mockResolvedValue(record());

      await service.update(1, 1, updateDto() as never, ACTOR);

      expect(audit.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          userId: ACTOR,
          entityId: '1',
          action: AuditAction.UPDATE,
          oldValue: expect.objectContaining({ populationValue: 1000 }),
        }),
      );
    });
  });

  describe('findAll', () => {
    it('paginates with PageQueryDto and returns a PageResponse', async () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[record()], 45]),
      };
      (repo as unknown as { createQueryBuilder: jest.Mock }).createQueryBuilder =
        jest.fn().mockReturnValue(qb);

      const page = await service.findAll(
        1,
        { page: 2, size: 20 },
        DataStatus.PENDING,
      );

      expect(villageFacade.assertExists).toHaveBeenCalledWith(1);
      expect(qb.skip).toHaveBeenCalledWith(20);
      expect(qb.take).toHaveBeenCalledWith(20);
      expect(qb.andWhere).toHaveBeenCalled();
      expect(page).toMatchObject({
        page: 2,
        size: 20,
        totalElements: 45,
        totalPages: 3,
      });
      expect(page.content).toHaveLength(1);
    });
  });

  describe('delete', () => {
    it('returns 404 for an unknown record', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(service.delete(1, 1, ACTOR)).rejects.toBeInstanceOf(
        ResourceNotFoundException,
      );
    });

    it('blocks deleting a VERIFIED record', async () => {
      repo.findOne.mockResolvedValue(
        record({ dataStatus: DataStatus.VERIFIED }),
      );

      await expect(service.delete(1, 1, ACTOR)).rejects.toBeInstanceOf(
        BusinessRuleViolationException,
      );
      expect(repo.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('rule 7: audits the delete in the same transaction', async () => {
      repo.findOne.mockResolvedValue(record());

      await service.delete(1, 1, ACTOR);

      expect(repo.delete).toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          userId: ACTOR,
          entityId: '1',
          action: AuditAction.DELETE,
          newValue: null,
        }),
      );
    });
  });
});
