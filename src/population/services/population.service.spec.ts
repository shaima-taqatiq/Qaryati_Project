import { AuditAction } from '../../audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import {
  DEFAULT_YEAR,
  FakePopulationDb,
} from '../testing/fake-db-spec';
import { PopulationService } from './population.service';

const { PENDING, DISPUTED, VERIFIED, REJECTED } = DataStatus;
const ACTOR = '7';
const EDITOR = '9';

describe('PopulationService', () => {
  let db: FakePopulationDb;
  let service: PopulationService;
  let sourceFacade: { exists: jest.Mock };
  let villageFacade: { assertExists: jest.Mock };

  beforeEach(() => {
    db = new FakePopulationDb();
    sourceFacade = { exists: jest.fn().mockResolvedValue(true) };
    villageFacade = { assertExists: jest.fn().mockResolvedValue(undefined) };

    service = new PopulationService(
      db.dataSource as never,
      db.repo as never,
      db.groups,
      sourceFacade as never,
      villageFacade as never,
    );
  });

  const createDto = (over: Record<string, unknown> = {}) => ({
    populationValue: 1000,
    referenceYear: DEFAULT_YEAR,
    sourceId: 10,
    ...over,
  });

  const updateDto = (over: Record<string, unknown> = {}) => ({
    version: 1,
    populationValue: 1200,
    ...over,
  });

  const auditActions = () => db.audits.map((a) => `${a.action}:${a.entityId}`);

  describe('create', () => {
    it('rule 1: rejects a missing source', async () => {
      await expect(
        service.create(1, createDto({ sourceId: undefined }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rule 1: rejects a source that does not exist', async () => {
      sourceFacade.exists.mockResolvedValue(false);

      await expect(
        service.create(1, createDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.rows).toHaveLength(0);
    });

    it('rule 5: rejects years outside 1800..current year', async () => {
      await expect(
        service.create(1, createDto({ referenceYear: 1799 }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      await expect(
        service.create(1, createDto({ referenceYear: 2099 }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rejects a reference date outside the year', async () => {
      await expect(
        service.create(
          1,
          createDto({ referenceDate: '2021-01-01' }) as never,
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('creates a PENDING record owned by the actor and never edited', async () => {
      const created = await service.create(1, createDto() as never, ACTOR);

      expect(created).toMatchObject({
        dataStatus: PENDING,
        createdBy: ACTOR,
        updatedBy: null,
        reviewedBy: null,
        verifiedBy: null,
      });
      expect(db.rows).toHaveLength(1);
    });

    it('rule 2: rejects the same village + year + source with 409', async () => {
      db.seed({ sourceId: '10' });

      await expect(
        service.create(1, createDto() as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.rows).toHaveLength(1);
      expect(db.audits).toHaveLength(0);
    });

    it('a REJECTED record does not block or conflict with a new claim', async () => {
      db.seed({ sourceId: '10', populationValue: 5, dataStatus: REJECTED });

      const created = await service.create(1, createDto() as never, ACTOR);

      expect(created.dataStatus).toBe(PENDING);
    });

    it('rule 3: keeps both and marks both DISPUTED in one transaction', async () => {
      const first = db.seed({ sourceId: '10', populationValue: 1000 });

      const created = await service.create(
        1,
        createDto({ sourceId: 11, populationValue: 1500 }) as never,
        ACTOR,
      );

      expect(created.dataStatus).toBe(DISPUTED);
      expect(db.statuses()[first.id]).toBe(DISPUTED);
      expect(db.row(first.id).version).toBe(2);
      expect(db.dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('rule 3: a VERIFIED record stays VERIFIED; only the new one is DISPUTED', async () => {
      const verified = db.seed({
        sourceId: '10',
        dataStatus: VERIFIED,
        verifiedBy: '3',
        reviewedBy: '3',
      });

      const created = await service.create(
        1,
        createDto({ sourceId: 11, populationValue: 1500 }) as never,
        ACTOR,
      );

      expect(created.dataStatus).toBe(DISPUTED);
      expect(db.row(verified.id)).toMatchObject({
        dataStatus: VERIFIED,
        verifiedBy: '3',
        version: 1,
      });
    });

    it('rule 3: with VERIFIED and PENDING siblings only the PENDING one is flipped', async () => {
      const verified = db.seed({ sourceId: '10', dataStatus: VERIFIED });
      const pending = db.seed({
        sourceId: '11',
        populationValue: 1000,
        dataStatus: PENDING,
      });

      await service.create(
        1,
        createDto({ sourceId: 12, populationValue: 2000 }) as never,
        ACTOR,
      );

      expect(db.statuses()).toMatchObject({
        [verified.id]: VERIFIED,
        [pending.id]: DISPUTED,
      });
    });

    it('rule 3: the same value from another source stays PENDING', async () => {
      const first = db.seed({ sourceId: '10', populationValue: 1000 });

      const created = await service.create(
        1,
        createDto({ sourceId: 11, populationValue: 1000 }) as never,
        ACTOR,
      );

      expect(created.dataStatus).toBe(PENDING);
      expect(db.statuses()[first.id]).toBe(PENDING);
    });

    it('does not touch records of other years', async () => {
      const other = db.seed({ referenceYear: 2010, populationValue: 1 });

      await service.create(
        1,
        createDto({ sourceId: 11, populationValue: 99 }) as never,
        ACTOR,
      );

      expect(db.row(other.id).version).toBe(1);
    });

    it('takes the advisory lock for the village and year before reading the group', async () => {
      await service.create(1, createDto() as never, ACTOR);

      expect(db.log[0]).toBe(`lock:1:${DEFAULT_YEAR}`);
      expect(db.log.indexOf(`lock:1:${DEFAULT_YEAR}`)).toBeLessThan(
        db.log.indexOf('find'),
      );
    });

    it('audits the create, then the sibling change, with a full snapshot', async () => {
      const first = db.seed({ sourceId: '10', populationValue: 1000 });

      await service.create(
        1,
        createDto({ sourceId: 11, populationValue: 1500 }) as never,
        ACTOR,
      );

      expect(auditActions()).toEqual([
        `${AuditAction.CREATE}:2`,
        `${AuditAction.UPDATE}:${first.id}`,
      ]);
      expect(db.audits[0]).toMatchObject({
        userId: ACTOR,
        oldValue: null,
        newValue: expect.objectContaining({
          createdBy: ACTOR,
          updatedBy: null,
          sourceId: '11',
          dataStatus: DISPUTED,
          _meta: { operation: 'CREATE' },
        }),
      });
      expect(db.audits[1].newValue).toMatchObject({
        dataStatus: DISPUTED,
        version: 2,
        _meta: {
          operation: 'RECOMPUTE',
          trigger: { entityId: 2, operation: 'CREATE' },
        },
      });
    });

    it('rolls everything back when the audit write fails', async () => {
      db.seed({ sourceId: '10', populationValue: 1000 });
      const before = JSON.stringify(db.rows);
      db.failAudit = true;

      await expect(
        service.create(
          1,
          createDto({ sourceId: 11, populationValue: 1500 }) as never,
          ACTOR,
        ),
      ).rejects.toThrow('audit write failed');

      expect(JSON.stringify(db.rows)).toBe(before);
    });
  });

  describe('update', () => {
    it('returns 404 for an unknown record', async () => {
      await expect(
        service.update(1, 99, updateDto() as never, EDITOR),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('returns 404 for a record of another village', async () => {
      const other = db.seed({ villageId: '2' });

      await expect(
        service.update(1, other.id, updateDto() as never, EDITOR),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it.each([VERIFIED, REJECTED])('U4/rule 4: %s records cannot be edited', async (status) => {
      const row = db.seed({ dataStatus: status });

      await expect(
        service.update(1, row.id, updateDto() as never, EDITOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.repo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('rule 6: a stale version returns 409 and writes nothing', async () => {
      const row = db.seed({ version: 3 });

      await expect(
        service.update(1, row.id, updateDto({ version: 1 }) as never, EDITOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.repo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('rule 6: losing the race on the conditional update returns 409', async () => {
      const row = db.seed();
      db.repo.update.mockResolvedValueOnce({ affected: 0 });

      await expect(
        service.update(1, row.id, updateDto() as never, EDITOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.audits).toHaveLength(0);
    });

    it('keeps sourceId and referenceYear from the stored record', async () => {
      const row = db.seed({ sourceId: '10' });

      await service.update(
        1,
        row.id,
        updateDto({ sourceId: 11, referenceYear: 2021 }) as never,
        EDITOR,
      );

      expect(db.row(row.id)).toMatchObject({
        sourceId: '10',
        referenceYear: DEFAULT_YEAR,
        populationValue: 1200,
      });
    });

    it('rejects a reference date outside the (immutable) year', async () => {
      const row = db.seed();

      await expect(
        service.update(
          1,
          row.id,
          updateDto({ referenceDate: '2021-05-05' }) as never,
          EDITOR,
        ),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    describe('U3: a no-op update', () => {
      it('returns the record without writing, bumping the version or auditing', async () => {
        const row = db.seed({ populationValue: 1200, note: 'n' });

        const result = await service.update(
          1,
          row.id,
          updateDto({ populationValue: 1200, note: 'n' }) as never,
          EDITOR,
        );

        expect(result).toMatchObject({ id: String(row.id), version: 1, updatedBy: null });
        expect(db.repo.update).not.toHaveBeenCalled();
        expect(db.audits).toHaveLength(0);
        expect(db.row(row.id).updatedBy).toBeNull();
      });

      it('still checks the version first', async () => {
        const row = db.seed({ populationValue: 1200, version: 4 });

        await expect(
          service.update(
            1,
            row.id,
            updateDto({ populationValue: 1200, version: 1 }) as never,
            EDITOR,
          ),
        ).rejects.toBeInstanceOf(ConflictException);
      });

      it('still validates the reference date', async () => {
        const row = db.seed({ populationValue: 1200 });

        await expect(
          service.update(
            1,
            row.id,
            updateDto({
              populationValue: 1200,
              referenceDate: '2025-01-01',
            }) as never,
            EDITOR,
          ),
        ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      });

      it('a body with only a version is a no-op', async () => {
        const row = db.seed();

        await service.update(1, row.id, { version: 1 } as never, EDITOR);

        expect(db.repo.update).not.toHaveBeenCalled();
      });
    });

    it('a substantive edit records the editor and bumps the version', async () => {
      const row = db.seed();

      const result = await service.update(
        1,
        row.id,
        updateDto() as never,
        EDITOR,
      );

      expect(result).toMatchObject({
        populationValue: 1200,
        updatedBy: EDITOR,
        createdBy: ACTOR,
        version: 2,
      });
    });

    it('clearing the note is a substantive edit', async () => {
      const row = db.seed({ note: 'to clear', populationValue: 1200 });

      const result = await service.update(
        1,
        row.id,
        updateDto({ populationValue: 1200, note: null }) as never,
        EDITOR,
      );

      expect(result).toMatchObject({ note: null, updatedBy: EDITOR });
    });

    it('D9/rule 3: an edit that creates a conflict disputes both records', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000 });
      const b = db.seed({ sourceId: '11', populationValue: 1000 });

      const result = await service.update(
        1,
        b.id,
        updateDto({ populationValue: 2000 }) as never,
        EDITOR,
      );

      expect(result.dataStatus).toBe(DISPUTED);
      expect(db.statuses()[a.id]).toBe(DISPUTED);
      expect(db.row(a.id).updatedBy).toBeNull();
    });

    it('D9/D2: an edit that removes the conflict releases both records to PENDING', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      const result = await service.update(
        1,
        b.id,
        updateDto({ populationValue: 1000 }) as never,
        EDITOR,
      );

      expect(result.dataStatus).toBe(PENDING);
      expect(db.statuses()[a.id]).toBe(PENDING);
      // the sibling's editor and reviewer fields are not an edit
      expect(db.row(a.id)).toMatchObject({ updatedBy: null, reviewedBy: null });
      expect(db.row(a.id).version).toBe(2);
    });

    it('U8: a VERIFIED sibling is never changed and keeps conflicting records DISPUTED', async () => {
      const verified = db.seed({
        sourceId: '10',
        populationValue: 1000,
        dataStatus: VERIFIED,
        verifiedBy: '3',
        verifiedAt: new Date(),
        reviewedBy: '3',
      });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      const stillConflicting = await service.update(
        1,
        b.id,
        updateDto({ populationValue: 3000 }) as never,
        EDITOR,
      );
      expect(stillConflicting.dataStatus).toBe(DISPUTED);

      const agreeing = await service.update(
        1,
        b.id,
        updateDto({ populationValue: 1000, version: 2 }) as never,
        EDITOR,
      );
      expect(agreeing.dataStatus).toBe(PENDING);

      expect(db.row(verified.id)).toMatchObject({
        dataStatus: VERIFIED,
        verifiedBy: '3',
        version: 1,
      });
    });

    it('takes the advisory lock for the record year after the key read and before the group read', async () => {
      const row = db.seed();

      await service.update(1, row.id, updateDto() as never, EDITOR);

      const lock = db.log.indexOf(`lock:1:${DEFAULT_YEAR}`);
      expect(db.log.indexOf('findOne')).toBeLessThan(lock);
      expect(lock).toBeLessThan(db.log.indexOf('find'));
    });

    it('audits old and new snapshots with the editor, then the sibling change', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000 });
      const b = db.seed({ sourceId: '11', populationValue: 1000 });

      await service.update(
        1,
        b.id,
        updateDto({ populationValue: 2000 }) as never,
        EDITOR,
      );

      expect(auditActions()).toEqual([
        `${AuditAction.UPDATE}:${b.id}`,
        `${AuditAction.UPDATE}:${a.id}`,
      ]);
      expect(db.audits[0]).toMatchObject({
        userId: EDITOR,
        oldValue: expect.objectContaining({
          populationValue: 1000,
          updatedBy: null,
          dataStatus: PENDING,
        }),
        newValue: expect.objectContaining({
          populationValue: 2000,
          updatedBy: EDITOR,
          dataStatus: DISPUTED,
          _meta: { operation: 'EDIT' },
        }),
      });
    });

    it('rolls the edit back when the audit write fails', async () => {
      const row = db.seed();
      const before = JSON.stringify(db.rows);
      db.failAudit = true;

      await expect(
        service.update(1, row.id, updateDto() as never, EDITOR),
      ).rejects.toThrow('audit write failed');

      expect(JSON.stringify(db.rows)).toBe(before);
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
        getManyAndCount: jest.fn().mockResolvedValue([[db.seed()], 45]),
      };
      (db.repo as unknown as { createQueryBuilder: jest.Mock }).createQueryBuilder =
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
      await expect(service.delete(1, 99, 1, ACTOR)).rejects.toBeInstanceOf(
        ResourceNotFoundException,
      );
    });

    it.each([VERIFIED, REJECTED])('U4: %s records cannot be deleted', async (status) => {
      const row = db.seed({ dataStatus: status });

      await expect(service.delete(1, row.id, Number(row.version), ACTOR)).rejects.toBeInstanceOf(
        BusinessRuleViolationException,
      );
      expect(db.rows).toHaveLength(1);
      expect(db.audits).toHaveLength(0);
    });

    it('ADR 003: rejects a stale expected version without deleting', async () => {
      const row = db.seed();

      await expect(
        service.delete(1, row.id, Number(row.version) - 1, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.rows).toHaveLength(1);
      expect(db.audits).toHaveLength(0);
    });

    it('deletes a PENDING record and audits the old snapshot', async () => {
      const row = db.seed();

      await service.delete(1, row.id, Number(row.version), ACTOR);

      expect(db.rows).toHaveLength(0);
      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          action: AuditAction.DELETE,
          entityId: String(row.id),
          oldValue: expect.objectContaining({ populationValue: 1000 }),
          newValue: null,
        }),
      ]);
    });

    it('takes the advisory lock like every other mutation', async () => {
      const row = db.seed();

      await service.delete(1, row.id, Number(row.version), ACTOR);

      expect(db.log).toContain(`lock:1:${DEFAULT_YEAR}`);
      expect(db.log.indexOf(`lock:1:${DEFAULT_YEAR}`)).toBeLessThan(
        db.log.indexOf(`delete:${row.id}`),
      );
    });

    it('D9: deleting a conflicting claim releases the others', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const c = db.seed({ sourceId: '12', populationValue: 2000, dataStatus: DISPUTED });

      await service.delete(1, a.id, Number(a.version), ACTOR);

      expect(db.statuses()).toEqual({ [b.id]: PENDING, [c.id]: PENDING });
      expect(auditActions()).toEqual([
        `${AuditAction.DELETE}:${a.id}`,
        `${AuditAction.UPDATE}:${b.id}`,
        `${AuditAction.UPDATE}:${c.id}`,
      ]);
      expect(db.audits[1].newValue).toMatchObject({
        _meta: { operation: 'RECOMPUTE', trigger: { entityId: a.id, operation: 'DELETE' } },
      });
    });

    it('D9/U8: a record still conflicting with a VERIFIED one stays DISPUTED', async () => {
      db.seed({ sourceId: '10', populationValue: 1000, dataStatus: VERIFIED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const c = db.seed({ sourceId: '12', populationValue: 2000, dataStatus: DISPUTED });

      await service.delete(1, c.id, Number(c.version), ACTOR);

      expect(db.statuses()[b.id]).toBe(DISPUTED);
    });

    it('rolls the delete back when the audit write fails', async () => {
      const row = db.seed();
      db.failAudit = true;

      await expect(service.delete(1, row.id, Number(row.version), ACTOR)).rejects.toThrow(
        'audit write failed',
      );

      expect(db.rows).toHaveLength(1);
    });
  });
});
