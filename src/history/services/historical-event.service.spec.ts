import { NotFoundException } from '@nestjs/common';

import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { FakeHistoryDb } from '../testing/fake-history-db-spec';
import { HistoricalEventService, TIMELINE_SQL } from './historical-event.service';

describe('HistoricalEventService', () => {
  let db: FakeHistoryDb;
  let service: HistoricalEventService;
  const body = (over: Record<string, unknown> = {}) =>
    ({ title: 'Battle', sourceId: 10, yearFrom: 1917, yearTo: 1918, ...over }) as never;

  beforeEach(() => {
    db = new FakeHistoryDb();
    service = new HistoricalEventService(
      db.dataSource as never,
      db.eventRepo as never,
      db.auditService as never,
      db.villageFacade as never,
      db.sourceFacade as never,
    );
  });

  describe('findAll (timeline, raw SQL)', () => {
    const row = (over: Record<string, unknown> = {}) => ({
      total: 41, id: 5, village_id: 1, year_from: 1917, year_to: null, title: 'Battle',
      description: null, source_id: 10, data_status: 'PENDING', created_by: 7,
      created_at: new Date('2026-01-01T00:00:00Z'), updated_at: new Date('2026-01-01T00:00:00Z'),
      verified_by: null, verified_at: null, version: 3, ...over,
    });
    let query: jest.Mock;

    beforeEach(() => {
      query = jest.fn();
      (db.eventRepo as unknown as { query: jest.Mock }).query = query;
    });

    it('binds village, limit and offset as parameters of the fixed timeline SQL', async () => {
      query.mockResolvedValue([row()]);
      await service.findAll(1, { page: 3, size: 20 });

      expect(query).toHaveBeenCalledWith(TIMELINE_SQL, ['1', 20, 40]);
      expect(TIMELINE_SQL).toMatch(/ORDER BY year_from ASC NULLS LAST, year_to ASC NULLS LAST, id ASC\s+LIMIT \$2 OFFSET \$3/);
      expect(TIMELINE_SQL).not.toMatch(/\$\{/);
    });

    it('maps raw rows to the public response with string ids and the exact total', async () => {
      query.mockResolvedValue([row(), row({ id: 6, year_from: null, verified_by: 9 })]);
      const page = await service.findAll(1, { page: 1, size: 20 });

      expect(page).toMatchObject({ page: 1, size: 20, totalElements: 41, totalPages: 3 });
      expect(page.content).toEqual([
        expect.objectContaining({ id: '5', villageId: '1', sourceId: '10', createdBy: '7', verifiedBy: null, yearFrom: 1917, yearTo: null, version: 3 }),
        expect.objectContaining({ id: '6', yearFrom: null, verifiedBy: '9' }),
      ]);
    });

    it('keeps the total for a page past the end (single all-NULL row)', async () => {
      query.mockResolvedValue([{ ...row(), id: null }]);
      await expect(service.findAll(1, { page: 9, size: 20 })).resolves.toMatchObject({
        content: [], totalElements: 41, totalPages: 3,
      });
    });

    it('returns an empty first page for a village without events', async () => {
      query.mockResolvedValue([{ total: 0, id: null }]);
      await expect(service.findAll(1, { page: 1, size: 20 })).resolves.toMatchObject({
        content: [], totalElements: 0, totalPages: 0,
      });
    });

    it('404s for a missing village before querying', async () => {
      await expect(service.findAll(99, { page: 1, size: 20 })).rejects.toBeInstanceOf(NotFoundException);
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('returns an event of the village only', async () => {
      const event = db.seedEvent({ villageId: '2' });
      await expect(service.findOne(2, event.id)).resolves.toMatchObject({ id: String(event.id) });
      await expect(service.findOne(1, event.id)).rejects.toBeInstanceOf(ResourceNotFoundException);
    });
  });

  describe('create', () => {
    it('creates a PENDING event, attributes the creator and audits it', async () => {
      const event = await service.create(1, body({ description: 'Details' }), '7');

      expect(event).toMatchObject({
        villageId: '1', title: 'Battle', description: 'Details', yearFrom: 1917, yearTo: 1918,
        sourceId: '10', dataStatus: DataStatus.PENDING, createdBy: '7', version: 1,
      });
      expect(db.audits).toEqual([
        expect.objectContaining({ action: 'CREATE', entityType: 'HistoricalEvent', entityId: event.id, userId: '7' }),
      ]);
    });

    it('stores omitted optional fields as null (undated events are allowed)', async () => {
      const event = await service.create(1, { title: 'Undated', sourceId: 10 } as never, '7');
      expect(event).toMatchObject({ yearFrom: null, yearTo: null, description: null });
    });

    it.each([
      ['yearTo before yearFrom', { yearFrom: 1950, yearTo: 1948 }],
      ['a future yearFrom', { yearFrom: new Date().getFullYear() + 1, yearTo: null }],
      ['a future yearTo', { yearFrom: 1900, yearTo: new Date().getFullYear() + 1 }],
    ])('rejects %s with 422 before writing', async (_name, years) => {
      await expect(service.create(1, body(years), '7')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.events).toHaveLength(0);
    });

    it('rejects a missing village (404) and a missing source (422)', async () => {
      await expect(service.create(99, body(), '7')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.create(1, body({ sourceId: 99 }), '7')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.events).toHaveLength(0);
    });

    it('rolls the event back when the audit write fails', async () => {
      db.failAudit = true;
      await expect(service.create(1, body(), '7')).rejects.toThrow('audit write failed');
      expect(db.events).toHaveLength(0);
    });
  });

  describe('replace', () => {
    it('replaces every field, bumps the version and audits before and after', async () => {
      const seeded = db.seedEvent({ description: 'old' });
      const event = await service.replace(1, seeded.id, body({ title: 'Renamed', version: 1 }), '7');

      // The source is fixed at creation and kept.
      expect(event).toMatchObject({ title: 'Renamed', sourceId: '10', description: null, version: 2, createdBy: '5' });
      expect(db.audits).toEqual([
        expect.objectContaining({
          action: 'UPDATE',
          oldValue: expect.objectContaining({ title: 'Battle nearby', version: 1 }),
          newValue: expect.objectContaining({ title: 'Renamed', version: 2 }),
        }),
      ]);
    });

    it('rejects a stale version without changing anything', async () => {
      const seeded = db.seedEvent();
      await expect(service.replace(1, seeded.id, body({ title: 'X', version: 0 }), '7')).rejects.toBeInstanceOf(ConflictException);
      expect(db.events[0]).toMatchObject({ title: 'Battle nearby', version: 1 });
      expect(db.audits).toHaveLength(0);
    });

    it('404s for an event of another village', async () => {
      const seeded = db.seedEvent({ villageId: '2' });
      await expect(service.replace(1, seeded.id, body({ version: 1 }), '7')).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('validates years on replace and never changes or re-checks the source', async () => {
      const seeded = db.seedEvent();
      await expect(service.replace(1, seeded.id, body({ yearFrom: 1950, yearTo: 1900, version: 1 }), '7'))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);

      db.sourceFacade.exists.mockClear();
      const event = await service.replace(1, seeded.id, body({ title: 'Kept source', version: 1 }), '7');
      expect(event.sourceId).toBe('10');
      expect(db.sourceFacade.exists).not.toHaveBeenCalled();
    });

    it('sends a verified event back to review and records the editor', async () => {
      const seeded = db.seedEvent({ dataStatus: DataStatus.VERIFIED, verifiedBy: '9', verifiedAt: new Date() });
      const event = await service.replace(1, seeded.id, body({ title: 'Edited', version: 1 }), '7');
      expect(event).toMatchObject({ dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null, updatedBy: '7' });
    });

    it('refuses to edit a rejected event (422) and changes nothing', async () => {
      const seeded = db.seedEvent({ dataStatus: DataStatus.REJECTED });
      await expect(service.replace(1, seeded.id, body({ title: 'Edited', version: 1 }), '7'))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.events[0]).toMatchObject({ dataStatus: DataStatus.REJECTED, version: 1, updatedBy: null });
      expect(db.audits).toHaveLength(0);
    });

    it('treats an identical PUT as a no-op', async () => {
      const seeded = db.seedEvent({ dataStatus: DataStatus.VERIFIED });
      const event = await service.replace(
        1, seeded.id,
        body({ title: 'Battle nearby', yearFrom: 1917, yearTo: 1918, sourceId: 10, version: 1 }),
        '7',
      );
      expect(event).toMatchObject({ version: 1, dataStatus: DataStatus.VERIFIED });
      expect(db.eventRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('rolls the update back when the audit write fails', async () => {
      const seeded = db.seedEvent();
      db.failAudit = true;
      await expect(service.replace(1, seeded.id, body({ title: 'X', version: 1 }), '7')).rejects.toThrow('audit write failed');
      expect(db.events[0]).toMatchObject({ title: 'Battle nearby', version: 1 });
    });
  });

  describe('delete', () => {
    it('deletes with the current version and audits the removed row', async () => {
      const seeded = db.seedEvent();
      await service.delete(1, seeded.id, 1, '7');
      expect(db.events).toHaveLength(0);
      expect(db.audits).toEqual([
        expect.objectContaining({ action: 'DELETE', entityId: String(seeded.id), newValue: null,
          oldValue: expect.objectContaining({ title: 'Battle nearby' }) }),
      ]);
    });

    it('rejects a stale version and a foreign event', async () => {
      const seeded = db.seedEvent();
      await expect(service.delete(1, seeded.id, 0, '7')).rejects.toBeInstanceOf(ConflictException);
      await expect(service.delete(2, seeded.id, 1, '7')).rejects.toBeInstanceOf(ResourceNotFoundException);
      expect(db.events).toHaveLength(1);
    });

    it('keeps the event when the audit write fails', async () => {
      const seeded = db.seedEvent();
      db.failAudit = true;
      await expect(service.delete(1, seeded.id, 1, '7')).rejects.toThrow('audit write failed');
      expect(db.events).toHaveLength(1);
    });
  });

  describe('changeStatus (review)', () => {
    const verify = (version = 1) => ({ status: DataStatus.VERIFIED, version }) as never;
    const reject = (version = 1) => ({ status: DataStatus.REJECTED, version, reason: 'no source support' }) as never;

    it('verifies an event and audits VERIFY with the reviewer', async () => {
      const seeded = db.seedEvent({ createdBy: '5' });
      const event = await service.changeStatus(1, seeded.id, verify(), '9');

      expect(event).toMatchObject({ dataStatus: DataStatus.VERIFIED, verifiedBy: '9', version: 2 });
      expect(db.audits).toEqual([
        expect.objectContaining({ action: 'VERIFY', entityType: 'HistoricalEvent', entityId: String(seeded.id), userId: '9' }),
      ]);
    });

    it('rejects an event with the reason in the audit row', async () => {
      const seeded = db.seedEvent();
      const event = await service.changeStatus(1, seeded.id, reject(), '9');

      expect(event).toMatchObject({ dataStatus: DataStatus.REJECTED, verifiedBy: null });
      expect(db.audits[0].newValue).toMatchObject({ _meta: { operation: 'REJECTED', reason: 'no source support' } });
    });

    it('refuses already decided events, stale versions and foreign events', async () => {
      const verified = db.seedEvent({ dataStatus: DataStatus.VERIFIED });
      await expect(service.changeStatus(1, verified.id, verify(), '9')).rejects.toBeInstanceOf(BusinessRuleViolationException);

      const pending = db.seedEvent();
      await expect(service.changeStatus(1, pending.id, verify(0), '9')).rejects.toBeInstanceOf(ConflictException);
      await expect(service.changeStatus(2, pending.id, verify(), '9')).rejects.toBeInstanceOf(ResourceNotFoundException);
      expect(db.audits).toHaveLength(0);
    });

    it('tells the reviewer of a REJECTED event to delete and recreate it, since it cannot be edited', async () => {
      const rejected = db.seedEvent({ dataStatus: DataStatus.REJECTED });
      await expect(service.changeStatus(1, rejected.id, verify(), '9')).rejects.toMatchObject({
        status: 422,
        response: { message: 'Record is already rejected; delete it and create a new one' },
      });
      expect(db.audits).toHaveLength(0);
    });

    it('refuses the creator and the latest editor as reviewers', async () => {
      const created = await service.create(1, body(), '5');
      await expect(service.changeStatus(1, Number(created.id), verify(), '5')).rejects.toBeInstanceOf(BusinessRuleViolationException);

      await service.replace(1, Number(created.id), body({ title: 'Edited', version: 1 }), '6');
      await expect(service.changeStatus(1, Number(created.id), verify(2), '6')).rejects.toBeInstanceOf(BusinessRuleViolationException);
      await expect(service.changeStatus(1, Number(created.id), verify(2), '9')).resolves.toMatchObject({ dataStatus: DataStatus.VERIFIED });
    });

    it('rolls the review back when the audit write fails', async () => {
      const seeded = db.seedEvent();
      db.failAudit = true;
      await expect(service.changeStatus(1, seeded.id, verify(), '9')).rejects.toThrow('audit write failed');
      expect(db.events[0]).toMatchObject({ dataStatus: DataStatus.PENDING, version: 1 });
    });
  });
});
