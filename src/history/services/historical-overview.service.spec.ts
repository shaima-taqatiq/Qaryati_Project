import { NotFoundException } from '@nestjs/common';

import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { FakeHistoryDb, uniqueViolationError } from '../testing/fake-history-db-spec';
import { HistoricalOverviewService } from './historical-overview.service';

describe('HistoricalOverviewService', () => {
  let db: FakeHistoryDb;
  let service: HistoricalOverviewService;

  beforeEach(() => {
    db = new FakeHistoryDb();
    service = new HistoricalOverviewService(
      db.dataSource as never,
      db.overviewRepo as never,
      db.auditService as never,
      db.villageFacade as never,
      db.sourceFacade as never,
    );
  });

  describe('get', () => {
    it('returns the overview', async () => {
      db.seedOverview();
      await expect(service.get(1)).resolves.toMatchObject({ villageId: '1', sourceId: '10', version: 1 });
    });

    it('404s for a missing village or a missing overview', async () => {
      await expect(service.get(99)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.get(1)).rejects.toBeInstanceOf(ResourceNotFoundException);
    });
  });

  describe('put: create', () => {
    it('inserts a PENDING overview, attributes the creator and audits it', async () => {
      const result = await service.put(1, { overview: 'Text', sourceId: 10 }, '7');

      expect(result.created).toBe(true);
      expect(result.overview).toMatchObject({
        villageId: '1', overview: 'Text', sourceId: '10',
        dataStatus: DataStatus.PENDING, createdBy: '7', verifiedBy: null, version: 1,
      });
      expect(db.overviewRepo.insert).toHaveBeenCalled();
      expect(db.overviewRepo.save).not.toHaveBeenCalled();
      expect(db.audits).toEqual([
        expect.objectContaining({ action: 'CREATE', entityType: 'HistoricalOverview', entityId: '1', userId: '7', oldValue: null }),
      ]);
    });

    it('rejects a version when nothing exists yet', async () => {
      await expect(service.put(1, { overview: 'Text', sourceId: 10, version: 0 }, '7'))
        .rejects.toBeInstanceOf(ConflictException);
      expect(db.overviews).toHaveLength(0);
    });

    it('rejects a missing village (404) and a missing source (422) before writing', async () => {
      await expect(service.put(99, { overview: 'Text', sourceId: 10 }, '7')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.put(1, { overview: 'Text', sourceId: 99 }, '7')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.dataSource.transaction).not.toHaveBeenCalled();
    });

    it('turns a concurrent first PUT (primary-key violation) into a 409', async () => {
      db.failNextInsert = uniqueViolationError('historical_overview_pkey');
      await expect(service.put(1, { overview: 'Text', sourceId: 10 }, '7')).rejects.toBeInstanceOf(ConflictException);
    });

    it('rolls the insert back when the audit write fails', async () => {
      db.failAudit = true;
      await expect(service.put(1, { overview: 'Text', sourceId: 10 }, '7')).rejects.toThrow('audit write failed');
      expect(db.overviews).toHaveLength(0);
      expect(db.audits).toHaveLength(0);
    });
  });

  describe('put: replace', () => {
    it('updates content, bumps the version and audits before and after', async () => {
      db.seedOverview();
      const result = await service.put(1, { overview: 'New', sourceId: 11, version: 1 }, '7');

      expect(result.created).toBe(false);
      expect(result.overview).toMatchObject({ overview: 'New', sourceId: '11', version: 2, createdBy: '5' });
      expect(db.audits).toEqual([
        expect.objectContaining({
          action: 'UPDATE',
          oldValue: expect.objectContaining({ overview: 'Founded in the Mamluk period.', version: 1 }),
          newValue: expect.objectContaining({ overview: 'New', version: 2 }),
        }),
      ]);
    });

    it('requires the current version', async () => {
      db.seedOverview();
      await expect(service.put(1, { overview: 'New', sourceId: 10 }, '7')).rejects.toBeInstanceOf(ConflictException);
      await expect(service.put(1, { overview: 'New', sourceId: 10, version: 0 }, '7')).rejects.toBeInstanceOf(ConflictException);
      expect(db.overviews[0]).toMatchObject({ overview: 'Founded in the Mamluk period.', version: 1 });
      expect(db.audits).toHaveLength(0);
    });

    it('sends verified content back to review and clears the verification', async () => {
      db.seedOverview({ dataStatus: DataStatus.VERIFIED, verifiedBy: '9', verifiedAt: new Date() });
      const { overview } = await service.put(1, { overview: 'New', sourceId: 10, version: 1 }, '7');
      expect(overview).toMatchObject({ dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null });
    });

    it('keeps any other status when content changes', async () => {
      db.seedOverview({ dataStatus: DataStatus.DISPUTED });
      const { overview } = await service.put(1, { overview: 'New', sourceId: 10, version: 1 }, '7');
      expect(overview.dataStatus).toBe(DataStatus.DISPUTED);
    });

    it('treats an identical PUT as a no-op: no version bump, no status reset, no audit', async () => {
      db.seedOverview({ dataStatus: DataStatus.VERIFIED, verifiedBy: '9' });
      const { overview } = await service.put(1, { overview: 'Founded in the Mamluk period.', sourceId: 10, version: 1 }, '7');
      expect(overview).toMatchObject({ version: 1, dataStatus: DataStatus.VERIFIED });
      expect(db.overviewRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('rolls the update back when the audit write fails', async () => {
      db.seedOverview();
      db.failAudit = true;
      await expect(service.put(1, { overview: 'New', sourceId: 10, version: 1 }, '7')).rejects.toThrow('audit write failed');
      expect(db.overviews[0]).toMatchObject({ overview: 'Founded in the Mamluk period.', version: 1 });
    });
  });

  describe('changeStatus (review)', () => {
    const verify = (version = 1) => ({ status: DataStatus.VERIFIED, version }) as never;
    const reject = (version = 1) => ({ status: DataStatus.REJECTED, version, reason: 'unsupported claim' }) as never;

    it('verifies PENDING content, records the reviewer and audits VERIFY in the same transaction', async () => {
      db.seedOverview({ createdBy: '5' });
      const overview = await service.changeStatus(1, verify(), '9');

      expect(overview).toMatchObject({ dataStatus: DataStatus.VERIFIED, verifiedBy: '9', version: 2 });
      expect(overview.verifiedAt).toBeInstanceOf(Date);
      expect(db.audits).toEqual([
        expect.objectContaining({
          action: 'VERIFY', entityType: 'HistoricalOverview', entityId: '1', userId: '9',
          oldValue: expect.objectContaining({ dataStatus: DataStatus.PENDING }),
          newValue: expect.objectContaining({ dataStatus: DataStatus.VERIFIED, _meta: { operation: 'VERIFIED', reason: null } }),
        }),
      ]);
    });

    it('rejects DISPUTED content with the reason in the audit row and no approval', async () => {
      db.seedOverview({ dataStatus: DataStatus.DISPUTED });
      const overview = await service.changeStatus(1, reject(), '9');

      expect(overview).toMatchObject({ dataStatus: DataStatus.REJECTED, verifiedBy: null, verifiedAt: null });
      expect(db.audits[0]).toMatchObject({
        action: 'REJECT', newValue: expect.objectContaining({ _meta: { operation: 'REJECTED', reason: 'unsupported claim' } }),
      });
    });

    it.each([DataStatus.VERIFIED, DataStatus.REJECTED])('refuses to review %s content (422)', async (status) => {
      db.seedOverview({ dataStatus: status });
      await expect(service.changeStatus(1, verify(), '9')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.audits).toHaveLength(0);
    });

    it('tells the reviewer of a REJECTED overview to edit it, since an edit reopens it', async () => {
      db.seedOverview({ dataStatus: DataStatus.REJECTED });
      await expect(service.changeStatus(1, verify(), '9')).rejects.toMatchObject({
        response: { message: 'Record is already rejected; edit it to request a new review' },
      });
    });

    it('rejects a stale version (409)', async () => {
      db.seedOverview();
      await expect(service.changeStatus(1, verify(0), '9')).rejects.toBeInstanceOf(ConflictException);
      expect(db.overviews[0]).toMatchObject({ dataStatus: DataStatus.PENDING, version: 1 });
    });

    it('refuses the creator and the latest editor (from the audit trail) as reviewers (422)', async () => {
      await service.put(1, { overview: 'Text', sourceId: 10 }, '5');
      await expect(service.changeStatus(1, verify(), '5')).rejects.toBeInstanceOf(BusinessRuleViolationException);

      await service.put(1, { overview: 'Edited', sourceId: 10, version: 1 }, '6');
      await expect(service.changeStatus(1, verify(2), '6')).rejects.toBeInstanceOf(BusinessRuleViolationException);

      await expect(service.changeStatus(1, verify(2), '9')).resolves.toMatchObject({ dataStatus: DataStatus.VERIFIED });
    });

    it('404s for a missing overview or village', async () => {
      await expect(service.changeStatus(1, verify(), '9')).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(service.changeStatus(99, verify(), '9')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rolls the review back when the audit write fails', async () => {
      db.seedOverview();
      db.failAudit = true;
      await expect(service.changeStatus(1, verify(), '9')).rejects.toThrow('audit write failed');
      expect(db.overviews[0]).toMatchObject({ dataStatus: DataStatus.PENDING, verifiedBy: null, version: 1 });
    });

    it('sends a rejected overview back to PENDING when it is rewritten', async () => {
      db.seedOverview({ dataStatus: DataStatus.REJECTED });
      const { overview } = await service.put(1, { overview: 'Corrected', sourceId: 11, version: 1 }, '7');
      expect(overview).toMatchObject({
        dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null, updatedBy: '7', version: 2,
      });
      expect(db.audits[0]).toMatchObject({
        action: 'UPDATE',
        oldValue: expect.objectContaining({ dataStatus: DataStatus.REJECTED }),
        newValue: expect.objectContaining({ dataStatus: DataStatus.PENDING }),
      });
    });

    it('sets updatedBy on a content edit only (not on create or review)', async () => {
      const { overview: created } = await service.put(1, { overview: 'First', sourceId: 10 }, '5');
      expect(created.updatedBy).toBeNull();
      const { overview: edited } = await service.put(1, { overview: 'Second', sourceId: 10, version: 1 }, '6');
      expect(edited.updatedBy).toBe('6');
      await expect(service.changeStatus(1, verify(2), '6')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      const verified = await service.changeStatus(1, verify(2), '9');
      expect(verified).toMatchObject({ dataStatus: DataStatus.VERIFIED, updatedBy: '6' });
    });
  });
});
