import { DataSource } from 'typeorm';

import {
  createTestDataSource,
  undoMigrationsThrough,
} from './helpers/test-database';

// Real-PostgreSQL checks of the V3 migration (population review columns).
// Runs only against the dedicated *_test database (see helpers/test-database).
describe('population_record review columns (PostgreSQL)', () => {
  const PREFIX = 'int-pop-schema';
  let ds: DataSource;
  let userA: string;
  let userB: string;
  let sourceId: string;
  let villageId: string;

  const cleanup = async () => {
    await ds.query('DELETE FROM village WHERE slug LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM source WHERE title LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM app_user WHERE username LIKE $1', [
      `${PREFIX}-%`,
    ]);
  };

  const insertUser = async (name: string): Promise<string> => {
    const [row] = await ds.query(
      `INSERT INTO app_user (username, email, password_hash, role)
       VALUES ($1, $2, 'not-a-real-hash', 'VERIFIER') RETURNING id`,
      [`${PREFIX}-${name}`, `${PREFIX}-${name}@test.local`],
    );
    return String(row.id);
  };

  const insertRecord = async (
    year: number,
    status: string,
    extra: { verifiedBy?: string | null; verifiedAt?: string | null } = {},
  ): Promise<string> => {
    const [row] = await ds.query(
      `INSERT INTO population_record
         (village_id, population_value, reference_year, source_id,
          data_status, created_by, verified_by, verified_at)
       VALUES ($1, 1000, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        villageId,
        year,
        sourceId,
        status,
        userA,
        extra.verifiedBy ?? null,
        extra.verifiedAt ?? null,
      ],
    );
    return String(row.id);
  };

  const fetchRecord = async (id: string) =>
    (await ds.query('SELECT * FROM population_record WHERE id = $1', [id]))[0];

  const columnNames = async (): Promise<string[]> =>
    (
      await ds.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'population_record'`,
      )
    ).map((r: { column_name: string }) => r.column_name);

  beforeAll(async () => {
    ds = await createTestDataSource();
    await ds.runMigrations();
    await cleanup();

    userA = await insertUser('a');
    userB = await insertUser('b');
    sourceId = String(
      (
        await ds.query(
          `INSERT INTO source (title, source_type)
           VALUES ($1, 'CENSUS') RETURNING id`,
          [`${PREFIX}-census`],
        )
      )[0].id,
    );
    villageId = String(
      (
        await ds.query(
          `INSERT INTO village (slug, name_ar, name_en, governorate_id)
           VALUES ($1, 'قرية', 'Village', 4) RETURNING id`,
          [`${PREFIX}-village`],
        )
      )[0].id,
    );
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await cleanup();
      await ds.destroy();
    }
  });

  it('runs against the dedicated test database', async () => {
    const [{ current_database: name }] = await ds.query(
      'SELECT current_database()',
    );
    expect(name).toMatch(/_test$/);
  });

  it('adds the four nullable columns with the intended types', async () => {
    const rows = await ds.query(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_name = 'population_record'
          AND column_name IN
              ('updated_by','reviewed_by','reviewed_at','review_reason')
        ORDER BY column_name`,
    );

    expect(rows).toEqual([
      expect.objectContaining({
        column_name: 'review_reason',
        data_type: 'text',
        is_nullable: 'YES',
        column_default: null,
      }),
      expect.objectContaining({
        column_name: 'reviewed_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      }),
      expect.objectContaining({
        column_name: 'reviewed_by',
        data_type: 'bigint',
        is_nullable: 'YES',
        column_default: null,
      }),
      expect.objectContaining({
        column_name: 'updated_by',
        data_type: 'bigint',
        is_nullable: 'YES',
        column_default: null,
      }),
    ]);
  });

  it('references app_user from updated_by and reviewed_by', async () => {
    const rows = await ds.query(
      `SELECT conname, pg_get_constraintdef(oid) AS def
         FROM pg_constraint
        WHERE conrelid = 'population_record'::regclass
          AND contype = 'f'
          AND conname IN ('population_record_updated_by_fkey',
                          'population_record_reviewed_by_fkey')
        ORDER BY conname`,
    );

    expect(rows.map((r: { conname: string }) => r.conname)).toEqual([
      'population_record_reviewed_by_fkey',
      'population_record_updated_by_fkey',
    ]);
    for (const row of rows) {
      expect(row.def).toContain('REFERENCES app_user(id)');
    }
  });

  it.each([
    ['updated_by', 1990],
    ['reviewed_by', 1991],
  ])(
    'rejects a %s that is not an existing user',
    async (column, year) => {
      const id = await insertRecord(year, 'PENDING');

      await expect(
        ds.query(`UPDATE population_record SET ${column} = 999999999 WHERE id = $1`, [
          id,
        ]),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
    },
  );

  it('leaves the new columns NULL on a freshly inserted record', async () => {
    const row = await fetchRecord(await insertRecord(1993, 'PENDING'));

    expect(row.updated_by).toBeNull();
    expect(row.reviewed_by).toBeNull();
    expect(row.reviewed_at).toBeNull();
    expect(row.review_reason).toBeNull();
  });

  it('stores review metadata independently of verified_by/verified_at', async () => {
    const id = await insertRecord(1992, 'PENDING');

    await ds.query(
      `UPDATE population_record
          SET updated_by = $2, reviewed_by = $3,
              reviewed_at = '2026-03-04T05:06:07Z',
              review_reason = 'typo in the census table'
        WHERE id = $1`,
      [id, userA, userB],
    );
    const row = await fetchRecord(id);

    expect(String(row.updated_by)).toBe(userA);
    expect(String(row.reviewed_by)).toBe(userB);
    expect(row.reviewed_at.toISOString()).toBe('2026-03-04T05:06:07.000Z');
    expect(row.review_reason).toBe('typo in the census table');
    // A reopened-style row: last review retained, no active verification.
    expect(row.verified_by).toBeNull();
    expect(row.verified_at).toBeNull();
  });

  it('adds no indexes and keeps the existing uniqueness rules', async () => {
    const rows = await ds.query(
      `SELECT indexname FROM pg_indexes
        WHERE tablename = 'population_record' ORDER BY indexname`,
    );

    expect(rows.map((r: { indexname: string }) => r.indexname)).toEqual([
      'idx_population_village',
      'population_record_pkey',
      'ux_population_one_verified_per_year',
      'ux_population_village_year_source',
    ]);
  });

  describe('migration DOWN and UP with existing data', () => {
    const verifiedAt = '2025-05-06T07:08:09Z';
    const years = {
      complete: 2001,
      onlyVerifier: 2002,
      noMetadata: 2003,
      pending: 2004,
      rejected: 2005,
    };
    const ids: Record<string, string> = {};

    afterAll(async () => {
      // Leave the schema at head even if an assertion failed midway.
      await ds.runMigrations();
    });

    it('DOWN removes exactly the four added columns and keeps data', async () => {
      const before = await columnNames();
      const rowCount = (
        await ds.query('SELECT count(*)::int AS n FROM population_record')
      )[0].n;

      // V6, V5, V4 and the two auth migrations (access sessions, audit
      // request-id index) sit on top of V3; their order depends on how the
      // database was migrated.
      await undoMigrationsThrough(ds, 'AddPopulationReviewColumns1700000000002');

      const after = await columnNames();
      expect(before.filter((c) => !after.includes(c)).sort()).toEqual([
        'review_reason',
        'reviewed_at',
        'reviewed_by',
        'updated_by',
      ]);
      expect(after.filter((c) => !before.includes(c))).toEqual([]);
      expect(
        (await ds.query('SELECT count(*)::int AS n FROM population_record'))[0]
          .n,
      ).toBe(rowCount);
    });

    it('UP backfills reviewed_* only from reliable verification metadata', async () => {
      // State of a pre-V3 database (the columns are gone after the DOWN above).
      ids.complete = await insertRecord(years.complete, 'VERIFIED', {
        verifiedBy: userB,
        verifiedAt,
      });
      ids.onlyVerifier = await insertRecord(years.onlyVerifier, 'VERIFIED', {
        verifiedBy: userB,
      });
      ids.noMetadata = await insertRecord(years.noMetadata, 'VERIFIED');
      ids.pending = await insertRecord(years.pending, 'PENDING');
      ids.rejected = await insertRecord(years.rejected, 'REJECTED', {
        verifiedBy: userB,
        verifiedAt,
      });

      await ds.runMigrations();

      const complete = await fetchRecord(ids.complete);
      expect(String(complete.reviewed_by)).toBe(userB);
      expect(complete.reviewed_at.toISOString()).toBe('2025-05-06T07:08:09.000Z');
      expect(complete.review_reason).toBeNull();
      expect(complete.updated_by).toBeNull();
      // the active-verification columns are left exactly as they were
      expect(String(complete.verified_by)).toBe(userB);

      // Missing metadata is never invented.
      for (const key of ['onlyVerifier', 'noMetadata', 'pending', 'rejected']) {
        const row = await fetchRecord(ids[key]);
        expect(row.reviewed_by).toBeNull();
        expect(row.reviewed_at).toBeNull();
        expect(row.review_reason).toBeNull();
        expect(row.updated_by).toBeNull();
      }
    });

    it('records the migration as applied once back at head', async () => {
      const applied = await ds.query(
        // id breaks the ties between the shared timestamps 002 and 003.
        `SELECT name FROM migrations ORDER BY timestamp, id`,
      );

      expect(applied.map((r: { name: string }) => r.name)).toEqual([
        'CreateTables1700000000000',
        'SeedGovernorates1700000000001',
        'AddPopulationReviewColumns1700000000002',
        'CreateAccessSessions1700000000002',
        'AddGeographyIndexesAndVersion1700000000003',
        'AddAuditRequestIdIndex1700000000003',
        'AddHistoryUpdatedBy1700000000004',
        'AddHistoricalEventTimelineIndex1700000000005',
      ]);
    });
  });
});
