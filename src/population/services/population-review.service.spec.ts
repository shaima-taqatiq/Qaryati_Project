import { AuditAction } from '../../audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { DEFAULT_YEAR, FakePopulationDb } from '../testing/fake-db-spec';
import { PopulationReviewService } from './population-review.service';
import { PopulationService } from './population.service';

const { PENDING, DISPUTED, VERIFIED, REJECTED } = DataStatus;

const CREATOR = '7';
const EDITOR = '9';
const REVIEWER = '20';
const OTHER_REVIEWER = '21';

describe('PopulationReviewService', () => {
  let db: FakePopulationDb;
  let service: PopulationReviewService;

  beforeEach(() => {
    db = new FakePopulationDb();
    service = new PopulationReviewService(db.dataSource as never, db.groups);
  });

  const decide = (
    status: DataStatus.VERIFIED | DataStatus.REJECTED,
    over: Record<string, unknown> = {},
  ) => ({ status, version: 1, ...over });

  const auditFor = (action: AuditAction) =>
    db.audits.filter((a) => a.action === action);

  describe('VERIFY', () => {
    it('verifies a PENDING record and records the reviewer and time', async () => {
      const row = db.seed({ updatedBy: EDITOR });

      const result = await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.VERIFIED, { reason: ' matches the census ' }) as never,
        REVIEWER,
      );

      expect(result).toMatchObject({
        dataStatus: VERIFIED,
        verifiedBy: REVIEWER,
        reviewedBy: REVIEWER,
        reviewReason: 'matches the census',
        updatedBy: EDITOR,
        createdBy: CREATOR,
        version: 2,
      });
      expect(result.verifiedAt).toBeInstanceOf(Date);
      expect(result.reviewedAt).toBeInstanceOf(Date);
    });

    it('a decision without a reason clears the previous review reason', async () => {
      const row = db.seed({ reviewedBy: '3', reviewReason: 'old reason' });

      const result = await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.VERIFIED) as never,
        REVIEWER,
      );

      expect(result.reviewReason).toBeNull();
    });

    it('D1: verifying one DISPUTED record leaves the competing claims DISPUTED, untouched', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      await service.changeStatus(1, a.id, decide(DataStatus.VERIFIED) as never, REVIEWER);

      expect(db.statuses()).toEqual({ [a.id]: VERIFIED, [b.id]: DISPUTED });
      expect(db.row(b.id).version).toBe(1);
      expect(db.row(b.id).reviewedBy).toBeNull();
    });

    it('D1/D10: another VERIFIED record for the year returns 409 and writes nothing', async () => {
      db.seed({ sourceId: '10', populationValue: 1000, dataStatus: VERIFIED });
      const b = db.seed({ sourceId: '11', populationValue: 1000 });

      await expect(
        service.changeStatus(1, b.id, decide(DataStatus.VERIFIED) as never, REVIEWER),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.repo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('audits a VERIFY with the old and new snapshots and the reason', async () => {
      const row = db.seed();

      await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.VERIFIED, { reason: 'ok' }) as never,
        REVIEWER,
      );

      expect(db.audits).toHaveLength(1);
      expect(db.audits[0]).toMatchObject({
        userId: REVIEWER,
        action: AuditAction.VERIFY,
        entityId: String(row.id),
        oldValue: expect.objectContaining({ dataStatus: PENDING, reviewedBy: null }),
        newValue: expect.objectContaining({
          dataStatus: VERIFIED,
          verifiedBy: REVIEWER,
          reviewedBy: REVIEWER,
          reviewReason: 'ok',
          _meta: { operation: 'VERIFY', reason: 'ok' },
        }),
      });
    });
  });

  describe('REJECT', () => {
    it('rejects a record, clears any active verification and keeps the reason', async () => {
      const row = db.seed({ dataStatus: DISPUTED });

      const result = await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.REJECTED, { reason: 'wrong year' }) as never,
        REVIEWER,
      );

      expect(result).toMatchObject({
        dataStatus: REJECTED,
        verifiedBy: null,
        verifiedAt: null,
        reviewedBy: REVIEWER,
        reviewReason: 'wrong year',
        updatedBy: null,
      });
      expect(auditFor(AuditAction.REJECT)[0].newValue).toMatchObject({
        _meta: { operation: 'REJECT', reason: 'wrong year' },
      });
    });

    it('D2: rejecting A releases B and C (A=1000, B=2000, C=2000)', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const c = db.seed({ sourceId: '12', populationValue: 2000, dataStatus: DISPUTED });

      await service.changeStatus(
        1,
        a.id,
        decide(DataStatus.REJECTED, { reason: 'x' }) as never,
        REVIEWER,
      );

      expect(db.statuses()).toEqual({
        [a.id]: REJECTED,
        [b.id]: PENDING,
        [c.id]: PENDING,
      });
      // the automated release is an UPDATE audit and never an edit
      expect(db.row(b.id)).toMatchObject({ updatedBy: null, reviewedBy: null });
      expect(auditFor(AuditAction.UPDATE).map((x) => x.entityId)).toEqual([
        String(b.id),
        String(c.id),
      ]);
      expect(auditFor(AuditAction.UPDATE)[0].newValue).toMatchObject({
        _meta: {
          operation: 'RECOMPUTE',
          trigger: { entityId: a.id, operation: 'REJECT' },
        },
      });
    });

    it('U8: rejecting B keeps C DISPUTED while a VERIFIED claim still conflicts with it', async () => {
      const verified = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: VERIFIED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const c = db.seed({ sourceId: '12', populationValue: 2000, dataStatus: DISPUTED });

      await service.changeStatus(
        1,
        b.id,
        decide(DataStatus.REJECTED, { reason: 'x' }) as never,
        REVIEWER,
      );

      expect(db.statuses()).toEqual({
        [verified.id]: VERIFIED,
        [b.id]: REJECTED,
        [c.id]: DISPUTED,
      });
    });

    it('rejecting after a VERIFIED claim agrees with the rest releases the survivors', async () => {
      db.seed({ sourceId: '10', populationValue: 1000, dataStatus: VERIFIED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const c = db.seed({ sourceId: '12', populationValue: 1000, dataStatus: DISPUTED });

      await service.changeStatus(
        1,
        b.id,
        decide(DataStatus.REJECTED, { reason: 'x' }) as never,
        REVIEWER,
      );

      expect(db.statuses()[c.id]).toBe(PENDING);
    });

    it('never rejects or verifies competing claims automatically', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      await service.changeStatus(
        1,
        a.id,
        decide(DataStatus.REJECTED, { reason: 'x' }) as never,
        REVIEWER,
      );

      expect([VERIFIED, REJECTED]).not.toContain(db.statuses()[b.id]);
    });
  });

  describe('transition and precedence rules (U5)', () => {
    it('returns 404 for an unknown record and for another village', async () => {
      const other = db.seed({ villageId: '2' });

      await expect(
        service.changeStatus(1, 99, decide(DataStatus.VERIFIED) as never, REVIEWER),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(
        service.changeStatus(1, other.id, decide(DataStatus.VERIFIED) as never, REVIEWER),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it.each([VERIFIED, REJECTED])('a %s record cannot be reviewed (422)', async (status) => {
      const row = db.seed({ dataStatus: status });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.REJECTED, { reason: 'x' }) as never, REVIEWER),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.audits).toHaveLength(0);
    });

    it('transition (422) is checked before the version (409)', async () => {
      const row = db.seed({ dataStatus: VERIFIED, version: 5 });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED, { version: 1 }) as never, REVIEWER),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('the version (409) is checked before independence (422)', async () => {
      const row = db.seed({ version: 5 });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED, { version: 1 }) as never, CREATOR),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('a stale version returns 409 and writes nothing', async () => {
      const row = db.seed({ version: 3 });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED) as never, REVIEWER),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.repo.update).not.toHaveBeenCalled();
    });

    it('losing the race on the conditional update returns 409 without auditing', async () => {
      const row = db.seed();
      db.repo.update.mockResolvedValueOnce({ affected: 0 });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED) as never, REVIEWER),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.audits).toHaveLength(0);
    });
  });

  describe('D8: reviewer independence', () => {
    it.each([DataStatus.VERIFIED, DataStatus.REJECTED])(
      'the creator cannot %s (422, whatever their role)',
      async (status) => {
        const row = db.seed();

        await expect(
          service.changeStatus(1, row.id, decide(status as never, { reason: 'x' }) as never, CREATOR),
        ).rejects.toBeInstanceOf(BusinessRuleViolationException);
        expect(db.row(row.id).dataStatus).toBe(PENDING);
      },
    );

    it('the latest substantive editor cannot review', async () => {
      const row = db.seed({ updatedBy: EDITOR });

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED) as never, EDITOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('compares ids as strings (the runtime id may be a number)', async () => {
      const row = db.seed();

      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED) as never, 7 as unknown as string),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('U1: the original verifier may verify a corrected record', async () => {
      const row = db.seed({
        updatedBy: EDITOR,
        reviewedBy: REVIEWER,
        reviewReason: 'first approval',
      });

      const result = await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.VERIFIED) as never,
        REVIEWER,
      );

      expect(result.dataStatus).toBe(VERIFIED);
    });
  });

  describe('locking, atomicity and audit', () => {
    it('takes the advisory lock after the key read and before the group read', async () => {
      const row = db.seed();

      await service.changeStatus(1, row.id, decide(DataStatus.VERIFIED) as never, REVIEWER);

      const lock = db.log.indexOf(`lock:1:${DEFAULT_YEAR}`);
      expect(db.log.indexOf('findOne')).toBeLessThan(lock);
      expect(lock).toBeLessThan(db.log.indexOf('find'));
      expect(db.dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('rolls back the decision and the sibling release when the audit write fails', async () => {
      const a = db.seed({ sourceId: '10', populationValue: 1000, dataStatus: DISPUTED });
      db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });
      const before = JSON.stringify(db.rows);
      db.failAudit = true;

      await expect(
        service.changeStatus(1, a.id, decide(DataStatus.REJECTED, { reason: 'x' }) as never, REVIEWER),
      ).rejects.toThrow('audit write failed');

      expect(JSON.stringify(db.rows)).toBe(before);
    });
  });

  describe('REOPEN (D6/U2)', () => {
    const verified = (over = {}) =>
      db.seed({
        dataStatus: VERIFIED,
        updatedBy: EDITOR,
        verifiedBy: REVIEWER,
        verifiedAt: new Date('2026-02-01T00:00:00Z'),
        reviewedBy: REVIEWER,
        reviewedAt: new Date('2026-02-01T00:00:00Z'),
        reviewReason: 'approved',
        ...over,
      });
    const dto = (over: Record<string, unknown> = {}) => ({
      version: 1,
      reason: ' transcription error ',
      ...over,
    });

    it('returns a lone VERIFIED record to PENDING and clears only the active verification', async () => {
      const row = verified();

      const result = await service.reopen(1, row.id, dto() as never, OTHER_REVIEWER);

      expect(result).toMatchObject({
        dataStatus: PENDING,
        verifiedBy: null,
        verifiedAt: null,
        // the last completed review is preserved
        reviewedBy: REVIEWER,
        reviewReason: 'approved',
        updatedBy: EDITOR,
        version: 2,
      });
      expect(result.reviewedAt).toEqual(new Date('2026-02-01T00:00:00Z'));
    });

    it('becomes DISPUTED when active conflicting values exist, leaving the others as they are', async () => {
      const row = verified({ sourceId: '10', populationValue: 1000 });
      const other = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      const result = await service.reopen(1, row.id, dto() as never, OTHER_REVIEWER);

      expect(result.dataStatus).toBe(DISPUTED);
      expect(db.row(other.id)).toMatchObject({ dataStatus: DISPUTED, version: 1 });
    });

    it('ignores REJECTED siblings when deciding PENDING versus DISPUTED', async () => {
      const row = verified({ sourceId: '10', populationValue: 1000 });
      db.seed({ sourceId: '11', populationValue: 2000, dataStatus: REJECTED });

      const result = await service.reopen(1, row.id, dto() as never, OTHER_REVIEWER);

      expect(result.dataStatus).toBe(PENDING);
    });

    it('records the actor, reason and time in the audit log', async () => {
      const row = verified();

      await service.reopen(1, row.id, dto() as never, OTHER_REVIEWER);

      expect(db.audits).toHaveLength(1);
      expect(db.audits[0]).toMatchObject({
        userId: OTHER_REVIEWER,
        action: AuditAction.UPDATE,
        entityId: String(row.id),
        oldValue: expect.objectContaining({
          dataStatus: VERIFIED,
          verifiedBy: REVIEWER,
        }),
        newValue: expect.objectContaining({
          dataStatus: PENDING,
          verifiedBy: null,
          reviewedBy: REVIEWER,
          _meta: expect.objectContaining({
            operation: 'REOPEN',
            reason: 'transcription error',
            reopenedBy: OTHER_REVIEWER,
            reopenedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          }),
        }),
      });
    });

    it.each([PENDING, DISPUTED, REJECTED])('a %s record cannot be reopened (422)', async (status) => {
      const row = db.seed({ dataStatus: status });

      await expect(
        service.reopen(1, row.id, dto() as never, OTHER_REVIEWER),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('returns 404 for an unknown record and 409 for a stale version', async () => {
      const row = verified({ version: 4 });

      await expect(
        service.reopen(1, 99, dto() as never, OTHER_REVIEWER),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(
        service.reopen(1, row.id, dto({ version: 1 }) as never, OTHER_REVIEWER),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.audits).toHaveLength(0);
    });

    it('is exempt from independence: the creator may withdraw an approval', async () => {
      const row = verified();

      const result = await service.reopen(1, row.id, dto() as never, CREATOR);

      expect(result.dataStatus).toBe(PENDING);
    });

    it('rolls back when the audit write fails', async () => {
      const row = verified();
      const before = JSON.stringify(db.rows);
      db.failAudit = true;

      await expect(
        service.reopen(1, row.id, dto() as never, OTHER_REVIEWER),
      ).rejects.toThrow('audit write failed');

      expect(JSON.stringify(db.rows)).toBe(before);
    });

    it('a year may temporarily have no VERIFIED value, so a sibling can then be verified', async () => {
      const a = verified({ sourceId: '10', populationValue: 1000 });
      const b = db.seed({ sourceId: '11', populationValue: 2000, dataStatus: DISPUTED });

      await service.reopen(1, a.id, dto() as never, OTHER_REVIEWER);
      const result = await service.changeStatus(
        1,
        b.id,
        decide(DataStatus.VERIFIED) as never,
        OTHER_REVIEWER,
      );

      expect(result.dataStatus).toBe(VERIFIED);
      expect(db.statuses()[a.id]).toBe(DISPUTED);
    });
  });

  describe('D5: correcting a same-source transcription error', () => {
    it('reopen -> an editor corrects the value -> a different reviewer verifies', async () => {
      const population = new PopulationService(
        db.dataSource as never,
        db.repo as never,
        db.groups,
        { exists: jest.fn() } as never,
        { assertExists: jest.fn() } as never,
      );
      const row = db.seed({
        populationValue: 12000,
        dataStatus: VERIFIED,
        verifiedBy: REVIEWER,
        reviewedBy: REVIEWER,
      });

      const reopened = await service.reopen(
        1,
        row.id,
        { version: 1, reason: 'typo: 12,800' } as never,
        REVIEWER,
      );
      expect(reopened).toMatchObject({ dataStatus: PENDING, version: 2 });

      const corrected = await population.update(
        1,
        row.id,
        { version: 2, populationValue: 12800 } as never,
        EDITOR,
      );
      expect(corrected).toMatchObject({
        populationValue: 12800,
        updatedBy: EDITOR,
        sourceId: row.sourceId,
        version: 3,
      });

      // the creator and the editor are blocked; the original verifier is not (U1)
      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED, { version: 3 }) as never, EDITOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      await expect(
        service.changeStatus(1, row.id, decide(DataStatus.VERIFIED, { version: 3 }) as never, CREATOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);

      const reverified = await service.changeStatus(
        1,
        row.id,
        decide(DataStatus.VERIFIED, { version: 3 }) as never,
        REVIEWER,
      );
      expect(reverified).toMatchObject({
        dataStatus: VERIFIED,
        populationValue: 12800,
        verifiedBy: REVIEWER,
        version: 4,
      });
    });
  });
});
