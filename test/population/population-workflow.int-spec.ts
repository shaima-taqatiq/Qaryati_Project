import { DataSource, QueryRunner } from 'typeorm';

import { AuditService } from '../../src/audit/audit.service';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../src/common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../src/common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../src/common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../src/common/verification/data-status.enum';
import { PopulationRecord } from '../../src/population/entities/population-record.entity';
import { PopulationGroupService } from '../../src/population/services/population-group.service';
import { PopulationReviewService } from '../../src/population/services/population-review.service';
import { PopulationService } from '../../src/population/services/population.service';
import { createTestDataSource } from './helpers/test-database';

// Real-PostgreSQL workflow checks for population records: conflict
// recalculation, review rules, version checks, advisory-lock serialization
// and audit rollback. Each scenario uses its own reference year, so groups
// (and their advisory locks) never overlap. Runs only against *_test.
//
// Concurrency is controlled, not timed: a separate connection holds the
// group's advisory lock, the competing requests are started and observed
// waiting in pg_locks, then the lock is released.
describe('population workflow (PostgreSQL)', () => {
  const PREFIX = 'int-pop-flow';
  let ds: DataSource;
  let audit: AuditService;
  let population: PopulationService;
  let review: PopulationReviewService;
  let villageId: number;
  const users: Record<'editor' | 'editor2' | 'reviewer' | 'reviewer2', string> =
    { editor: '', editor2: '', reviewer: '', reviewer2: '' };
  const sources: number[] = [];

  const exists = (table: string) => async (id: number) =>
    (await ds.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).length > 0;
  const villageFacade = {
    exists: exists('village'),
    assertExists: async (id: number) => {
      if (!(await exists('village')(id))) throw new ResourceNotFoundException('Village not found');
    },
  };
  const sourceFacade = { exists: exists('source') };

  const record = (id: string | number) =>
    ds.getRepository(PopulationRecord).findOneByOrFail({ id: Number(id) });
  const statuses = async (year: number) =>
    (await ds.query(
      `SELECT id, population_value, data_status, version FROM population_record
        WHERE village_id = $1 AND reference_year = $2 ORDER BY id`,
      [villageId, year],
    )) as { id: number; population_value: number; data_status: DataStatus; version: number }[];
  const auditActions = async (id: string | number) =>
    (
      (await ds.query(
        `SELECT action, new_value->'_meta'->>'operation' AS op FROM audit_log
          WHERE entity_type = 'PopulationRecord' AND entity_id = $1 ORDER BY id`,
        [id],
      )) as { action: string; op: string | null }[]
    ).map((a) => `${a.action}:${a.op}`);

  const create = (year: number, populationValue: number, source: number, by = users.editor) =>
    population.create(villageId, { populationValue, referenceYear: year, sourceId: source }, by);
  const verify = async (id: string, by: string, version?: number) =>
    review.changeStatus(
      villageId, Number(id),
      { status: DataStatus.VERIFIED, version: version ?? Number((await record(id)).version) } as never,
      by,
    );
  const reject = async (id: string, by: string) =>
    review.changeStatus(
      villageId, Number(id),
      { status: DataStatus.REJECTED, version: Number((await record(id)).version), reason: 'wrong census page' } as never,
      by,
    );

  // Holds the (village, year) advisory lock on its own connection.
  const holdGroupLock = async (year: number): Promise<QueryRunner> => {
    const holder = ds.createQueryRunner();
    await holder.connect();
    await holder.startTransaction();
    await holder.query('SELECT pg_advisory_xact_lock($1, $2)', [villageId, year]);
    return holder;
  };
  const releaseGroupLock = async (holder: QueryRunner) => {
    await holder.commitTransaction();
    await holder.release();
  };
  // Waits until `count` sessions are queued on the group's advisory lock.
  const waitForWaiters = async (year: number, count: number) => {
    for (let i = 0; i < 200; i++) {
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM pg_locks
          WHERE locktype = 'advisory' AND NOT granted
            AND classid = $1 AND objid = $2 AND objsubid = 2`,
        [villageId, year],
      );
      if (n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`expected ${count} sessions waiting on the group lock`);
  };

  const cleanup = async () => {
    await ds.query(`DELETE FROM audit_log WHERE entity_type = 'PopulationRecord'
                     AND user_id IN (SELECT id FROM app_user WHERE username LIKE $1)`, [`${PREFIX}-%`]);
    // Cascades to the fixture village's population records.
    await ds.query('DELETE FROM village WHERE slug LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM source WHERE title LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM app_user WHERE username LIKE $1', [`${PREFIX}-%`]);
  };

  beforeAll(async () => {
    ds = await createTestDataSource([PopulationRecord, AuditLog]);
    await ds.runMigrations();
    await cleanup();

    for (const name of Object.keys(users) as (keyof typeof users)[]) {
      users[name] = String((await ds.query(
        `INSERT INTO app_user (username, email, password_hash, role)
         VALUES ($1, $2, 'not-a-real-hash', $3) RETURNING id`,
        [`${PREFIX}-${name}`, `${PREFIX}-${name}@test.local`, name.startsWith('reviewer') ? 'VERIFIER' : 'EDITOR'],
      ))[0].id);
    }
    villageId = Number((await ds.query(
      `INSERT INTO village (slug, name_ar, name_en, governorate_id)
       VALUES ($1, 'قرية', 'Village', 4) RETURNING id`,
      [`${PREFIX}-village`],
    ))[0].id);
    for (const n of [1, 2, 3]) {
      sources.push(Number((await ds.query(
        `INSERT INTO source (title, source_type) VALUES ($1, 'CENSUS') RETURNING id`,
        [`${PREFIX}-source-${n}`],
      ))[0].id));
    }

    audit = new AuditService();
    const groups = new PopulationGroupService(audit);
    population = new PopulationService(
      ds, ds.getRepository(PopulationRecord), groups, sourceFacade as never, villageFacade as never,
    );
    review = new PopulationReviewService(ds, groups);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (ds?.isInitialized) {
      await cleanup();
      await ds.destroy();
    }
  });

  it('runs against the dedicated test database', async () => {
    const [{ current_database: name }] = await ds.query('SELECT current_database()');
    expect(name).toBe('qaryati_test');
  });

  it('1. creates and retrieves a record with a valid source, and filters by status', async () => {
    const created = await create(1901, 1000, sources[0]);
    expect(created).toMatchObject({
      populationValue: 1000, referenceYear: 1901, sourceId: String(sources[0]),
      dataStatus: DataStatus.PENDING, createdBy: users.editor, version: 1,
    });

    const pending = await population.findAll(villageId, { page: 1, size: 20 }, DataStatus.PENDING);
    expect(pending.content.map((r) => r.id)).toContain(created.id);
    const verified = await population.findAll(villageId, { page: 1, size: 20 }, DataStatus.VERIFIED);
    expect(verified.content.map((r) => r.id)).not.toContain(created.id);

    await expect(create(1901, 5, 999999999)).rejects.toBeInstanceOf(BusinessRuleViolationException);
    expect(await auditActions(created.id)).toEqual(['CREATE:CREATE']);
  });

  it('2-4. marks conflicting claims DISPUTED and recalculates the whole set after a rejection', async () => {
    const a = await create(1902, 1000, sources[0]);
    const b = await create(1902, 1200, sources[1]);
    const c = await create(1902, 1000, sources[2]);

    // A and C agree with each other but both conflict with B.
    expect((await statuses(1902)).map((r) => r.data_status)).toEqual([
      DataStatus.DISPUTED, DataStatus.DISPUTED, DataStatus.DISPUTED,
    ]);
    expect(await auditActions(a.id)).toEqual(['CREATE:CREATE', 'UPDATE:RECOMPUTE']);

    await reject(b.id, users.reviewer);

    const after = await statuses(1902);
    expect(after.map((r) => r.data_status)).toEqual([
      DataStatus.PENDING, DataStatus.REJECTED, DataStatus.PENDING,
    ]);
    expect(await auditActions(c.id)).toEqual(['CREATE:CREATE', 'UPDATE:RECOMPUTE']);
    expect(await auditActions(b.id)).toEqual(['CREATE:CREATE', 'REJECT:REJECT']);
  });

  it('5-6. verifies one claim, keeps the rival reviewable, and never allows two VERIFIED', async () => {
    const a = await create(1903, 1000, sources[0]);
    const b = await create(1903, 1200, sources[1]);

    await verify(a.id, users.reviewer);
    expect((await statuses(1903)).map((r) => r.data_status)).toEqual([
      DataStatus.VERIFIED, DataStatus.DISPUTED,
    ]);

    await expect(verify(b.id, users.reviewer)).rejects.toBeInstanceOf(ConflictException);
    // The partial unique index is the backstop for any other write path.
    await expect(
      ds.query(`UPDATE population_record SET data_status = 'VERIFIED' WHERE id = $1`, [b.id]),
    ).rejects.toMatchObject({ driverError: { code: '23505', constraint: 'ux_population_one_verified_per_year' } });

    // The rival is still reviewable: it can be rejected.
    await expect(reject(b.id, users.reviewer)).resolves.toMatchObject({ dataStatus: DataStatus.REJECTED });
    expect((await record(a.id)).dataStatus).toBe(DataStatus.VERIFIED);
  });

  it('7. blocks creators and latest editors from reviewing their own records', async () => {
    const r = await create(1904, 1000, sources[0], users.editor);
    await expect(verify(r.id, users.editor)).rejects.toBeInstanceOf(BusinessRuleViolationException);

    const edited = await population.update(
      villageId, Number(r.id), { version: Number((await record(r.id)).version), populationValue: 1001 }, users.editor2,
    );
    expect(edited.updatedBy).toBe(users.editor2);
    await expect(verify(r.id, users.editor2)).rejects.toBeInstanceOf(BusinessRuleViolationException);
    await expect(reject(r.id, users.editor2)).rejects.toBeInstanceOf(BusinessRuleViolationException);

    expect(await record(r.id)).toMatchObject({ dataStatus: DataStatus.PENDING, reviewedBy: null });
    await expect(verify(r.id, users.reviewer)).resolves.toMatchObject({ dataStatus: DataStatus.VERIFIED });
  });

  it('8. reopens a VERIFIED record, corrects it from the same source and re-verifies independently', async () => {
    const r = await create(1905, 1000, sources[0], users.editor);
    await verify(r.id, users.reviewer);

    // A verified record is frozen until reopened.
    await expect(
      population.update(villageId, Number(r.id), { version: Number((await record(r.id)).version), populationValue: 1100 }, users.editor2),
    ).rejects.toBeInstanceOf(BusinessRuleViolationException);

    const reopened = await review.reopen(
      villageId, Number(r.id), { version: Number((await record(r.id)).version), reason: 'transcription error' }, users.reviewer,
    );
    expect(reopened).toMatchObject({ dataStatus: DataStatus.PENDING, verifiedBy: null, reviewedBy: users.reviewer });

    const corrected = await population.update(
      villageId, Number(r.id), { version: reopened.version, populationValue: 1100 }, users.editor2,
    );
    expect(corrected).toMatchObject({ populationValue: 1100, sourceId: String(sources[0]), referenceYear: 1905 });

    // The corrector cannot approve their own correction; another reviewer can.
    await expect(verify(r.id, users.editor2)).rejects.toBeInstanceOf(BusinessRuleViolationException);
    await expect(verify(r.id, users.reviewer2)).resolves.toMatchObject({
      dataStatus: DataStatus.VERIFIED, verifiedBy: users.reviewer2, populationValue: 1100,
    });
    expect(await auditActions(r.id)).toEqual([
      'CREATE:CREATE', 'VERIFY:VERIFY', 'UPDATE:REOPEN', 'UPDATE:EDIT', 'VERIFY:VERIFY',
    ]);
  });

  it('9. rejects stale versions on edit, review and reopen without changing the row', async () => {
    const r = await create(1906, 1000, sources[0]);
    const stale = Number((await record(r.id)).version);
    await population.update(villageId, Number(r.id), { version: stale, populationValue: 1001 }, users.editor);

    await expect(population.update(villageId, Number(r.id), { version: stale, populationValue: 1002 }, users.editor))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(verify(r.id, users.reviewer, stale)).rejects.toBeInstanceOf(ConflictException);

    await verify(r.id, users.reviewer);
    await expect(review.reopen(villageId, Number(r.id), { version: stale, reason: 'x' }, users.reviewer))
      .rejects.toBeInstanceOf(ConflictException);

    expect(await record(r.id)).toMatchObject({ populationValue: 1001, dataStatus: DataStatus.VERIFIED, version: stale + 2 });
  });

  describe('10-12. concurrency on independent connections', () => {
    it('10a. lets only one of two rival claims be verified concurrently', async () => {
      const a = await create(1910, 1000, sources[0]);
      const b = await create(1910, 1200, sources[1]);
      const versions = [Number((await record(a.id)).version), Number((await record(b.id)).version)];

      const holder = await holdGroupLock(1910);
      const first = verify(a.id, users.reviewer, versions[0]);
      await waitForWaiters(1910, 1);
      const second = verify(b.id, users.reviewer2, versions[1]);
      await waitForWaiters(1910, 2);
      await releaseGroupLock(holder);

      const [ra, rb] = await Promise.allSettled([first, second]);
      expect(ra.status).toBe('fulfilled');
      expect(rb).toMatchObject({ status: 'rejected', reason: expect.any(ConflictException) });
      expect((await statuses(1910)).map((r) => r.data_status)).toEqual([DataStatus.VERIFIED, DataStatus.DISPUTED]);
    });

    it('10b. applies only one of two concurrent reviews of the same record', async () => {
      const r = await create(1911, 1000, sources[0]);
      const version = Number((await record(r.id)).version);

      const holder = await holdGroupLock(1911);
      const first = verify(r.id, users.reviewer, version);
      await waitForWaiters(1911, 1);
      const second = review.changeStatus(
        villageId, Number(r.id), { status: DataStatus.REJECTED, version, reason: 'duplicate' } as never, users.reviewer2,
      );
      await waitForWaiters(1911, 2);
      await releaseGroupLock(holder);

      const [r1, r2] = await Promise.allSettled([first, second]);
      expect(r1.status).toBe('fulfilled');
      // The loser sees the already-verified record (422) under the lock.
      expect(r2).toMatchObject({ status: 'rejected', reason: expect.any(BusinessRuleViolationException) });
      // bigint columns arrive as numbers at runtime (global pg type parser).
      const stored = await record(r.id);
      expect(stored.dataStatus).toBe(DataStatus.VERIFIED);
      expect(String(stored.verifiedBy)).toBe(users.reviewer);
      expect(await auditActions(r.id)).toEqual(['CREATE:CREATE', 'VERIFY:VERIFY']);
    });

    it('11. creates only one of two concurrent duplicate claims', async () => {
      const holder = await holdGroupLock(1912);
      const first = create(1912, 1000, sources[0]);
      await waitForWaiters(1912, 1);
      const second = create(1912, 1500, sources[0], users.editor2);
      await waitForWaiters(1912, 2);
      await releaseGroupLock(holder);

      const [r1, r2] = await Promise.allSettled([first, second]);
      expect(r1.status).toBe('fulfilled');
      expect(r2).toMatchObject({ status: 'rejected', reason: expect.any(ConflictException) });
      expect(await statuses(1912)).toHaveLength(1);
    });

    it('12a. DELETE first: a queued edit of the same record gets 404', async () => {
      const r = await create(1913, 1000, sources[0]);
      const version = Number((await record(r.id)).version);

      const holder = await holdGroupLock(1913);
      const removal = population.delete(villageId, Number(r.id), version, users.editor);
      await waitForWaiters(1913, 1);
      const edit = population.update(villageId, Number(r.id), { version, populationValue: 1001 }, users.editor2);
      await waitForWaiters(1913, 2);
      await releaseGroupLock(holder);

      const [d, e] = await Promise.allSettled([removal, edit]);
      expect(d.status).toBe('fulfilled');
      expect(e).toMatchObject({ status: 'rejected', reason: expect.any(ResourceNotFoundException) });
      expect(await statuses(1913)).toHaveLength(0);
      expect(await auditActions(r.id)).toEqual(['CREATE:CREATE', 'DELETE:null']);
    });

    // DELETE carries the expected version (ADR 003/005): a DELETE queued
    // behind an edit of the same record is refused instead of removing data
    // the deleter has not seen.
    it('12b. edit first: a queued DELETE with the old version gets 409 and the edit survives', async () => {
      const a = await create(1914, 1000, sources[0]);
      const version = Number((await record(a.id)).version);

      const holder = await holdGroupLock(1914);
      const edit = population.update(villageId, Number(a.id), { version, populationValue: 1200 }, users.editor2);
      await waitForWaiters(1914, 1);
      const removal = population.delete(villageId, Number(a.id), version, users.editor);
      await waitForWaiters(1914, 2);
      await releaseGroupLock(holder);

      const [e, d] = await Promise.allSettled([edit, removal]);
      expect(e.status).toBe('fulfilled');
      expect(d).toMatchObject({ status: 'rejected', reason: expect.any(ConflictException) });
      expect(await statuses(1914)).toEqual([
        expect.objectContaining({ id: Number(a.id), population_value: 1200, version: version + 1 }),
      ]);
      expect(await auditActions(a.id)).toEqual(['CREATE:CREATE', 'UPDATE:EDIT']);
    });
  });

  describe('13. audit failure rolls back the mutation and its status recalculation', () => {
    it('on create: the new claim and the sibling recompute both disappear', async () => {
      const a = await create(1920, 1000, sources[0]);
      const before = await statuses(1920);
      const original = audit.record.bind(audit);
      let calls = 0;
      // 1st call: CREATE audit of the new claim; 2nd: RECOMPUTE of A -> fail.
      jest.spyOn(audit, 'record').mockImplementation((manager, input) => {
        calls++;
        if (calls === 2) return Promise.reject(new Error('audit write failed'));
        return original(manager, input);
      });

      await expect(create(1920, 1200, sources[1])).rejects.toThrow('audit write failed');

      expect(calls).toBe(2);
      expect(await statuses(1920)).toEqual(before);
      expect(await auditActions(a.id)).toEqual(['CREATE:CREATE']);
    });

    it('on reject: the review and the siblings returning to PENDING are both undone', async () => {
      const a = await create(1921, 1000, sources[0]);
      const b = await create(1921, 1200, sources[1]);
      const before = await statuses(1921);
      const version = Number((await record(b.id)).version);
      const original = audit.record.bind(audit);
      let calls = 0;
      jest.spyOn(audit, 'record').mockImplementation((manager, input) => {
        calls++;
        if (calls === 2) return Promise.reject(new Error('audit write failed'));
        return original(manager, input);
      });

      await expect(
        review.changeStatus(villageId, Number(b.id), { status: DataStatus.REJECTED, version, reason: 'x' } as never, users.reviewer),
      ).rejects.toThrow('audit write failed');

      expect(await statuses(1921)).toEqual(before);
      expect(await record(b.id)).toMatchObject({ reviewedBy: null, reviewReason: null });
      expect(await auditActions(b.id)).toEqual(['CREATE:CREATE']);
      expect(await auditActions(a.id)).toEqual(['CREATE:CREATE', 'UPDATE:RECOMPUTE']);
    });
  });

  // village.id is BIGINT; the (village, year) advisory lock takes int4 keys.
  it('14. creates and reviews records for a village id beyond the INTEGER range', async () => {
    const bigVillageId = 3000000000;
    await ds.query(
      `INSERT INTO village (id, slug, name_ar, governorate_id) VALUES ($1, $2, 'قرية', 4)`,
      [bigVillageId, `${PREFIX}-big-id`],
    );

    const created = await population.create(
      bigVillageId, { populationValue: 640, referenceYear: 1950, sourceId: sources[0] }, users.editor,
    );
    expect(created).toMatchObject({ referenceYear: 1950, dataStatus: DataStatus.PENDING });

    const reviewed = await review.changeStatus(
      bigVillageId, Number(created.id), { status: DataStatus.VERIFIED, version: Number(created.version) } as never, users.reviewer,
    );
    expect(reviewed).toMatchObject({ dataStatus: DataStatus.VERIFIED });
  });
});
