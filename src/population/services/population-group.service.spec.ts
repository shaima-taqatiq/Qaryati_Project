import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';
import { DEFAULT_YEAR, FakePopulationDb } from '../testing/fake-db-spec';
import { PopulationGroupService } from './population-group.service';

const { PENDING, DISPUTED, VERIFIED, REJECTED } = DataStatus;

describe('PopulationGroupService', () => {
  let db: FakePopulationDb;
  let groups: PopulationGroupService;

  beforeEach(() => {
    db = new FakePopulationDb();
    groups = db.groups;
  });

  describe('locking protocol', () => {
    it('openForRecord: key read, then the advisory lock, then the locked group read', async () => {
      const row = db.seed();

      const { target, group } = await groups.openForRecord(
        db.manager as never,
        1,
        row.id,
      );

      expect(db.log).toEqual(['findOne', `lock:1:${DEFAULT_YEAR}`, 'find']);
      expect(target.id).toBe(row.id);
      expect(group).toHaveLength(1);
    });

    it('openForRecord: asks the database to lock the rows it reads', async () => {
      const row = db.seed();

      await groups.openForRecord(db.manager as never, 1, row.id);

      expect(db.repo.find).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
    });

    it('openForRecord: loads the whole group including REJECTED records, ordered by id', async () => {
      db.seed({ dataStatus: REJECTED });
      const target = db.seed();
      db.seed({ referenceYear: 2010 });

      const { group } = await groups.openForRecord(
        db.manager as never,
        1,
        target.id,
      );

      expect(group.map((r) => r.id)).toEqual([1, 2]);
    });

    it('openForRecord: 404 for an unknown record or another village, before any lock', async () => {
      const other = db.seed({ villageId: '2' });

      await expect(
        groups.openForRecord(db.manager as never, 1, 99),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(
        groups.openForRecord(db.manager as never, 1, other.id),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
      expect(db.manager.query).not.toHaveBeenCalled();
    });

    it('openForRecord: 404 when the record was deleted between the key read and the lock', async () => {
      const row = db.seed();
      db.repo.find.mockResolvedValueOnce([]);

      await expect(
        groups.openForRecord(db.manager as never, 1, row.id),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('openForYear: locks the village + year before reading', async () => {
      await groups.openForYear(db.manager as never, 5, 1999);

      expect(db.log).toEqual(['lock:5:1999', 'find']);
    });
  });

  describe('helpers', () => {
    it('active() excludes REJECTED records only', () => {
      const rows = [PENDING, DISPUTED, VERIFIED, REJECTED].map((s, i) =>
        Object.assign(new PopulationRecord(), { id: i + 1, dataStatus: s }),
      );

      expect(PopulationGroupService.active(rows).map((r) => r.dataStatus)).toEqual([
        PENDING,
        DISPUTED,
        VERIFIED,
      ]);
    });

    it('changes() keeps only differing statuses and skips the record the caller writes', () => {
      const a = { id: 1, dataStatus: PENDING };
      const b = { id: 2, dataStatus: DISPUTED };
      const c = { id: 3, dataStatus: PENDING };

      const result = PopulationGroupService.changes(
        [
          { record: a, status: DISPUTED },
          { record: b, status: PENDING },
          { record: c, status: PENDING },
        ],
        a,
      );

      expect(result).toEqual([{ record: b, status: PENDING }]);
    });

    it('changes() also skips by id for a copy of the written record', () => {
      const original = { id: 4, dataStatus: PENDING };
      const copy = { id: 4, dataStatus: PENDING };

      expect(
        PopulationGroupService.changes(
          [{ record: copy, status: DISPUTED }],
          original,
        ),
      ).toEqual([]);
    });
  });

  describe('applyStatuses', () => {
    it('writes only the status, version and timestamp: never an editor or reviewer', async () => {
      const row = db.seed({
        updatedBy: '9',
        reviewedBy: '3',
        reviewReason: 'earlier decision',
      });

      await groups.applyStatuses(
        db.manager as never,
        '20',
        [{ record: row, status: DISPUTED }],
        { entityId: 5, operation: 'CREATE' },
      );

      const patch = db.repo.update.mock.calls[0][1];
      expect(Object.keys(patch).sort()).toEqual(['dataStatus', 'updatedAt', 'version']);
      expect(db.row(row.id)).toMatchObject({
        dataStatus: DISPUTED,
        version: 2,
        updatedBy: '9',
        reviewedBy: '3',
        reviewReason: 'earlier decision',
      });
    });

    it('audits an UPDATE whose new snapshot carries the incremented version and a RECOMPUTE trigger', async () => {
      const row = db.seed({ version: 4 });

      await groups.applyStatuses(
        db.manager as never,
        '20',
        [{ record: row, status: DISPUTED }],
        { entityId: 5, operation: 'EDIT' },
      );

      expect(db.audits[0]).toMatchObject({
        userId: '20',
        action: AuditAction.UPDATE,
        oldValue: expect.objectContaining({ dataStatus: PENDING, version: 4 }),
        newValue: expect.objectContaining({
          dataStatus: DISPUTED,
          version: 5,
          _meta: { operation: 'RECOMPUTE', trigger: { entityId: 5, operation: 'EDIT' } },
        }),
      });
    });

    it('does nothing for an empty change list', async () => {
      await groups.applyStatuses(db.manager as never, '20', [], {
        entityId: 1,
        operation: 'EDIT',
      });

      expect(db.repo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });
  });

  describe('audit snapshot', () => {
    it('covers value, source, people, timestamps, reasons, status and version', () => {
      const record = Object.assign(new PopulationRecord(), {
        id: 1,
        villageId: 3 as unknown as string,
        populationValue: 1200,
        referenceYear: 2017,
        referenceDate: '2017-12-31',
        sourceId: 4 as unknown as string,
        note: 'n',
        dataStatus: VERIFIED,
        createdBy: '7',
        updatedBy: '9',
        verifiedBy: '20',
        verifiedAt: new Date('2026-02-01T00:00:00Z'),
        reviewedBy: '20',
        reviewedAt: new Date('2026-02-01T00:00:00Z'),
        reviewReason: 'approved',
        version: 6,
      });

      expect(PopulationGroupService.snapshot(record)).toEqual({
        villageId: '3',
        populationValue: 1200,
        referenceYear: 2017,
        referenceDate: '2017-12-31',
        sourceId: '4',
        note: 'n',
        dataStatus: VERIFIED,
        createdBy: '7',
        updatedBy: '9',
        verifiedBy: '20',
        verifiedAt: '2026-02-01T00:00:00.000Z',
        reviewedBy: '20',
        reviewedAt: '2026-02-01T00:00:00.000Z',
        reviewReason: 'approved',
        version: 6,
      });
    });

    it('uses null (never "undefined") for absent people and timestamps', () => {
      const snapshot = PopulationGroupService.snapshot(
        Object.assign(new PopulationRecord(), { id: 1, version: 1 }),
      );

      expect(snapshot).toMatchObject({
        createdBy: null,
        updatedBy: null,
        verifiedBy: null,
        verifiedAt: null,
        reviewedBy: null,
        reviewedAt: null,
        reviewReason: null,
      });
    });

    it('stores the request id from the request context, and null outside one', async () => {
      const row = db.seed();

      await requestContext.run({ requestId: 'req-123' }, () =>
        groups.audit(db.manager as never, '7', row.id, AuditAction.CREATE, null, row),
      );
      await groups.audit(db.manager as never, '7', row.id, AuditAction.CREATE, null, row);

      expect(db.audits.map((a) => a.requestId)).toEqual(['req-123', null]);
    });

    it('puts the metadata in new_value only, never in old_value', async () => {
      const row = db.seed();

      await groups.audit(
        db.manager as never,
        '7',
        row.id,
        AuditAction.UPDATE,
        row,
        row,
        { operation: 'EDIT' },
      );

      expect(db.audits[0].oldValue).not.toHaveProperty('_meta');
      expect(db.audits[0].newValue).toHaveProperty('_meta', { operation: 'EDIT' });
    });
  });
});
