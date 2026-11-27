import { BadRequestException, ExecutionContext, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';

import { AuditService } from '../../src/audit/audit.service';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { RolesGuard } from '../../src/common/auth/roles.guard';
import { BusinessRuleViolationException } from '../../src/common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../src/common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../src/common/verification/data-status.enum';
import { HistoricalEventController } from '../../src/history/controllers/historical-event.controller';
import { UpdateHistoryStatusDto } from '../../src/history/dto/history.dto';
import { HistoricalEvent } from '../../src/history/entities/historical-event.entity';
import { HistoricalOverview } from '../../src/history/entities/historical-overview.entity';
import { HistoricalEventService } from '../../src/history/services/historical-event.service';
import { HistoricalOverviewService } from '../../src/history/services/historical-overview.service';
import {
  createTestDataSource,
  undoMigrationsThrough,
} from '../population/helpers/test-database';

// Real-PostgreSQL checks for the history tables: CHECK and FK constraints,
// timeline ordering, the first-PUT race, versions and the audit trail.
// Runs only against the *_test database.
describe('history (PostgreSQL)', () => {
  const PREFIX = 'int-hist';
  let ds: DataSource;
  let overviews: HistoricalOverviewService;
  let events: HistoricalEventService;
  let actor: string;
  let editor2: string;
  let reviewer: string;
  let villageId: number;
  let sourceId: number;

  const exists = (table: string) => async (id: number) =>
    (await ds.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).length > 0;
  const villageFacade = { exists: exists('village'), assertExists: async () => undefined };
  const sourceFacade = { exists: exists('source') };

  const audits = async (entityType: string) =>
    ds.query(
      'SELECT action, entity_id FROM audit_log WHERE entity_type = $1 AND user_id = $2 ORDER BY id',
      [entityType, actor],
    );

  const cleanup = async () => {
    await ds.query(`DELETE FROM audit_log WHERE entity_type IN ('HistoricalOverview','HistoricalEvent')
                     AND user_id IN (SELECT id FROM app_user WHERE username LIKE $1)`, [`${PREFIX}-%`]);
    // Cascades to historical_overview and historical_event.
    await ds.query('DELETE FROM village WHERE slug LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM source WHERE title LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM app_user WHERE username LIKE $1', [`${PREFIX}-%`]);
  };

  beforeAll(async () => {
    ds = await createTestDataSource([HistoricalOverview, HistoricalEvent, AuditLog]);
    await ds.runMigrations();
    await cleanup();

    actor = String((await ds.query(
      `INSERT INTO app_user (username, email, password_hash, role)
       VALUES ($1, $2, 'not-a-real-hash', 'EDITOR') RETURNING id`,
      [`${PREFIX}-editor`, `${PREFIX}-editor@test.local`],
    ))[0].id);
    villageId = Number((await ds.query(
      `INSERT INTO village (slug, name_ar, name_en, governorate_id)
       VALUES ($1, 'قرية', 'Village', 4) RETURNING id`,
      [`${PREFIX}-village`],
    ))[0].id);
    sourceId = Number((await ds.query(
      `INSERT INTO source (title, source_type) VALUES ($1, 'BOOK') RETURNING id`,
      [`${PREFIX}-source`],
    ))[0].id);

    const addUser = async (name: string, role: string) =>
      String((await ds.query(
        `INSERT INTO app_user (username, email, password_hash, role)
         VALUES ($1, $2, 'not-a-real-hash', $3) RETURNING id`,
        [`${PREFIX}-${name}`, `${PREFIX}-${name}@test.local`, role],
      ))[0].id);
    editor2 = await addUser('editor2', 'EDITOR');
    reviewer = await addUser('reviewer', 'VERIFIER');

    const audit = new AuditService();
    overviews = new HistoricalOverviewService(
      ds, ds.getRepository(HistoricalOverview), audit, villageFacade as never, sourceFacade as never,
    );
    events = new HistoricalEventService(
      ds, ds.getRepository(HistoricalEvent), audit, villageFacade as never, sourceFacade as never,
    );
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await cleanup();
      await ds.destroy();
    }
  });

  it('runs against the dedicated test database', async () => {
    const [{ current_database: name }] = await ds.query('SELECT current_database()');
    expect(name).toMatch(/_test$/);
  });

  describe('schema constraints (backstop for the API rules)', () => {
    it('rejects yearTo before yearFrom and an unknown source in raw SQL', async () => {
      await expect(ds.query(
        `INSERT INTO historical_event (village_id, year_from, year_to, title, source_id)
         VALUES ($1, 1950, 1948, 'x', $2)`, [villageId, sourceId],
      )).rejects.toMatchObject({ driverError: { code: '23514' } });
      await expect(ds.query(
        `INSERT INTO historical_event (village_id, title, source_id) VALUES ($1, 'x', -1)`, [villageId],
      )).rejects.toMatchObject({ driverError: { code: '23503' } });
    });
  });

  describe('overview', () => {
    it('lets only one of two first PUTs create the row', async () => {
      const results = await Promise.allSettled([
        overviews.put(villageId, { overview: 'A', sourceId }, actor),
        overviews.put(villageId, { overview: 'B', sourceId }, actor),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(ConflictException);
      expect(await ds.query('SELECT 1 FROM historical_overview WHERE village_id = $1', [villageId])).toHaveLength(1);
    });

    it('replaces with the current version, rejects a stale one and resets VERIFIED', async () => {
      const current = await overviews.get(villageId);
      await ds.query(
        `UPDATE historical_overview SET data_status = 'VERIFIED', verified_by = $2, verified_at = now()
         WHERE village_id = $1`, [villageId, actor],
      );

      const { overview } = await overviews.put(villageId, { overview: 'Edited', sourceId, version: current.version }, actor);
      expect(overview).toMatchObject({
        overview: 'Edited', version: current.version + 1,
        dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null,
      });
      await expect(overviews.put(villageId, { overview: 'Stale', sourceId, version: current.version }, actor))
        .rejects.toBeInstanceOf(ConflictException);
      expect((await audits('HistoricalOverview')).map((a: { action: string }) => a.action)).toEqual(['CREATE', 'UPDATE']);
    });
  });

  describe('events', () => {
    it('returns the timeline chronologically with undated events last', async () => {
      const create = (title: string, yearFrom: number | null, yearTo: number | null = null) =>
        events.create(villageId, { title, sourceId, yearFrom, yearTo }, actor);

      await create('undated', null);
      await create('1948', 1948);
      await create('ancient', -300, 100);
      await create('1917-1920', 1917, 1920);
      await create('1917-1918', 1917, 1918);

      const page = await events.findAll(villageId, { page: 1, size: 20 });
      expect(page.content.map((e) => e.title)).toEqual(['ancient', '1917-1918', '1917-1920', '1948', 'undated']);
      expect(page.totalElements).toBe(5);

      const second = await events.findAll(villageId, { page: 2, size: 2 });
      expect(second.content.map((e) => e.title)).toEqual(['1917-1920', '1948']);
    });

    it('raw timeline SQL: keeps the total past the last page and maps every column', async () => {
      const past = await events.findAll(villageId, { page: 9, size: 2 });
      expect(past).toMatchObject({ content: [], totalElements: 5, totalPages: 3 });

      const [first] = (await events.findAll(villageId, { page: 1, size: 1 })).content;
      expect(first).toEqual({
        id: expect.stringMatching(/^\d+$/), villageId: String(villageId),
        yearFrom: -300, yearTo: 100, title: 'ancient', description: null,
        sourceId: String(sourceId), dataStatus: DataStatus.PENDING, createdBy: actor,
        createdAt: expect.any(Date), updatedAt: expect.any(Date), updatedBy: null,
        verifiedBy: null, verifiedAt: null, version: 1,
      });
    });

    it('raw timeline SQL: returns an empty page for a village without events', async () => {
      const [{ id }] = await ds.query(
        `INSERT INTO village (slug, name_ar, name_en, governorate_id)
         VALUES ($1, 'قرية', 'Empty', 4) RETURNING id`,
        [`${PREFIX}-empty`],
      );
      await expect(events.findAll(Number(id), { page: 1, size: 20 })).resolves.toEqual({
        content: [], page: 1, size: 20, totalElements: 0, totalPages: 0,
      });
    });

    it('raw timeline SQL: treats SQL-like text purely as data (parameter binding)', async () => {
      const payload = `x'); DROP TABLE historical_event; --`;
      const created = await events.create(villageId, { title: payload, sourceId, yearFrom: 2000 }, actor);

      const page = await events.findAll(villageId, { page: 1, size: 100 });
      expect(page.content.find((e) => e.id === created.id)?.title).toBe(payload);
      expect((await ds.query(`SELECT to_regclass('public.historical_event') AS t`))[0].t).toBe('historical_event');
    });

    it('rejects a stale version and deletes with the current one', async () => {
      const event = await events.create(villageId, { title: 'To edit', sourceId }, actor);
      const edited = await events.replace(villageId, Number(event.id), { title: 'Edited', version: event.version }, actor);
      expect(edited.version).toBe(event.version + 1);

      await expect(events.replace(villageId, Number(event.id), { title: 'Stale', version: event.version }, actor))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(events.delete(villageId, Number(event.id), event.version, actor))
        .rejects.toBeInstanceOf(ConflictException);

      await events.delete(villageId, Number(event.id), edited.version, actor);
      expect(await ds.query('SELECT 1 FROM historical_event WHERE id = $1', [event.id])).toHaveLength(0);
    });

    it('rolls the change back when the audit write fails', async () => {
      const failing = new HistoricalEventService(
        ds, ds.getRepository(HistoricalEvent),
        { record: async () => { throw new Error('audit write failed'); } } as never,
        villageFacade as never, sourceFacade as never,
      );
      const [{ count: before }] = await ds.query('SELECT count(*) FROM historical_event WHERE village_id = $1', [villageId]);

      await expect(failing.create(villageId, { title: 'Lost', sourceId }, actor)).rejects.toThrow('audit write failed');

      const [{ count: after }] = await ds.query('SELECT count(*) FROM historical_event WHERE village_id = $1', [villageId]);
      expect(after).toBe(before);
    });
  });

  describe('review (ADR 007)', () => {
    const decide = (status: 'VERIFIED' | 'REJECTED', version: number, reason?: string) =>
      ({ status, version, reason }) as never;

    it('verifies an event; the latest editor (updated_by, V5) and the creator cannot review it', async () => {
      const event = await events.create(villageId, { title: 'Reviewed', sourceId, yearFrom: 1900 }, actor);
      expect(event.updatedBy).toBeNull();
      const edited = await events.replace(villageId, Number(event.id), { title: 'Reviewed (edited)', version: event.version }, editor2);
      const [stored] = await ds.query('SELECT created_by, updated_by FROM historical_event WHERE id = $1', [event.id]);
      expect([String(stored.created_by), String(stored.updated_by)]).toEqual([actor, editor2]);

      await expect(events.changeStatus(villageId, Number(event.id), decide('VERIFIED', edited.version), editor2))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);
      await expect(events.changeStatus(villageId, Number(event.id), decide('VERIFIED', edited.version), actor))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);

      const verified = await events.changeStatus(villageId, Number(event.id), decide('VERIFIED', edited.version), reviewer);
      expect(verified).toMatchObject({ dataStatus: DataStatus.VERIFIED, verifiedBy: reviewer, version: edited.version + 1 });

      const [row] = await ds.query(
        `SELECT action, user_id, new_value->'_meta' AS meta FROM audit_log
          WHERE entity_type = 'HistoricalEvent' AND entity_id = $1 ORDER BY id DESC LIMIT 1`, [event.id]);
      expect(row).toMatchObject({ action: 'VERIFY', meta: { operation: 'VERIFIED', reason: null } });
      expect(String(row.user_id)).toBe(reviewer);

      // Decided content is not reviewed again.
      await expect(events.changeStatus(villageId, Number(event.id), decide('REJECTED', verified.version, 'x'), reviewer))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rejects the overview with a reason; a stale version is a conflict', async () => {
      const current = await overviews.get(villageId);
      await expect(overviews.changeStatus(villageId, decide('REJECTED', current.version - 1, 'stale'), reviewer))
        .rejects.toBeInstanceOf(ConflictException);

      const rejected = await overviews.changeStatus(villageId, decide('REJECTED', current.version, 'No source support'), reviewer);
      expect(rejected).toMatchObject({ dataStatus: DataStatus.REJECTED, verifiedBy: null });

      const [row] = await ds.query(
        `SELECT action, new_value->'_meta'->>'reason' AS reason FROM audit_log
          WHERE entity_type = 'HistoricalOverview' AND entity_id = $1 ORDER BY id DESC LIMIT 1`, [villageId]);
      expect(row).toEqual({ action: 'REJECT', reason: 'No source support' });

      // The overview is rewritten as a whole: an edit sends it back to review.
      const { overview: rewritten } = await overviews.put(villageId, { overview: 'Retry', sourceId, version: rejected.version }, actor);
      expect(rewritten).toMatchObject({ dataStatus: DataStatus.PENDING, verifiedBy: null, updatedBy: actor });
    });

    it('refuses to edit a REJECTED event (422) and changes nothing', async () => {
      const event = await events.create(villageId, { title: 'To reject', sourceId }, actor);
      const rejected = await events.changeStatus(villageId, Number(event.id), decide('REJECTED', event.version, 'no support'), reviewer);
      await expect(events.replace(villageId, Number(event.id), { title: 'Retry', version: rejected.version }, actor))
        .rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(await events.findOne(villageId, Number(event.id))).toMatchObject({ dataStatus: DataStatus.REJECTED, title: 'To reject' });
    });

    it('requires a reason to reject (400 from the global validation rules)', async () => {
      const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
      await expect(pipe.transform({ status: 'REJECTED', version: 1 }, { type: 'body', metatype: UpdateHistoryStatusDto }))
        .rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets only ADMIN and VERIFIER reach the review route (403 for EDITOR, through the real RolesGuard)', () => {
      const guard = new RolesGuard(new Reflector());
      const context = (role: string) => ({
        getHandler: () => Reflect.get(HistoricalEventController.prototype, 'updateStatus') as () => unknown,
        getClass: () => HistoricalEventController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: actor, role } }) }),
      }) as unknown as ExecutionContext;

      expect(() => guard.canActivate(context('EDITOR'))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(context('VIEWER'))).toThrow(ForbiddenException);
      expect(guard.canActivate(context('VERIFIER'))).toBe(true);
      expect(guard.canActivate(context('ADMIN'))).toBe(true);
    });
  });

  describe('migration V6 (timeline index, ADR 008)', () => {
    afterAll(() => ds.runMigrations());

    it('UP replaces the village index with the timeline index; DOWN restores it', async () => {
      const indexes = async () => (await ds.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'historical_event' ORDER BY indexname`,
      )).map((r: { indexdef: string }) => r.indexdef.replace(/^.*USING btree /, ''));

      expect(await indexes()).toEqual(['(id)', '(village_id, year_from, year_to, id)']);
      await undoMigrationsThrough(ds, 'AddHistoricalEventTimelineIndex1700000000005');
      expect(await indexes()).toEqual(['(id)', '(village_id)']);
      await ds.runMigrations();
      expect(await indexes()).toEqual(['(id)', '(village_id, year_from, year_to, id)']);
    });
  });

  describe('migration V5 (updated_by)', () => {
    // Leave the schema at head even if an assertion failed midway.
    afterAll(() => ds.runMigrations());

    it('DOWN drops only updated_by; UP backfills it from the latest UPDATE audit row', async () => {
      const columns = async () => (await ds.query(
        `SELECT table_name || '.' || column_name AS c FROM information_schema.columns
          WHERE table_name IN ('historical_event', 'historical_overview') ORDER BY 1`,
      )).map((r: { c: string }) => r.c);
      const before = await columns();

      // V6 (and, on older test databases, the two auth migrations) sit on top of V5.
      await undoMigrationsThrough(ds, 'AddHistoryUpdatedBy1700000000004');
      const after = await columns();
      expect(before.filter((c: string) => !after.includes(c))).toEqual([
        'historical_event.updated_by', 'historical_overview.updated_by',
      ]);

      // Pre-V5 state: the latest editor exists only in audit_log.
      const [{ id }] = await ds.query(
        `INSERT INTO historical_event (village_id, title, source_id, created_by)
         VALUES ($1, 'Pre-V5', $2, $3) RETURNING id`, [villageId, sourceId, actor]);
      const untouched = (await ds.query(
        `INSERT INTO historical_event (village_id, title, source_id, created_by)
         VALUES ($1, 'Pre-V5 untouched', $2, $3) RETURNING id`, [villageId, sourceId, actor]))[0].id;
      for (const [action, user] of [['CREATE', actor], ['UPDATE', actor], ['UPDATE', editor2], ['VERIFY', reviewer]]) {
        await ds.query(
          `INSERT INTO audit_log (user_id, entity_type, entity_id, action) VALUES ($1, 'HistoricalEvent', $2, $3)`,
          [user, id, action]);
      }

      await ds.runMigrations();

      const rows = await ds.query(
        'SELECT id, updated_by FROM historical_event WHERE id IN ($1, $2) ORDER BY id', [id, untouched]);
      expect(rows.map((r: { updated_by: string | null }) => r.updated_by && String(r.updated_by)))
        .toEqual([editor2, null]);
    });
  });
});
