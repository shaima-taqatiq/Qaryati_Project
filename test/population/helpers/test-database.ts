import { resolve } from 'path';
import { config as loadDotenv } from 'dotenv';
import { DataSource, DataSourceOptions } from 'typeorm';

import '../../../src/common/config/postgres-types';
import { CreateTables1700000000000 } from '../../../src/database/migrations/1700000000000-CreateTables';
import { SeedGovernorates1700000000001 } from '../../../src/database/migrations/1700000000001-SeedGovernorates';
import { AddPopulationReviewColumns1700000000002 } from '../../../src/database/migrations/1700000000002-AddPopulationReviewColumns';
import { AddGeographyIndexesAndVersion1700000000003 } from '../../../src/database/migrations/1700000000003-AddGeographyIndexesAndVersion';
import { AddHistoryUpdatedBy1700000000004 } from '../../../src/database/migrations/1700000000004-AddHistoryUpdatedBy';
import { AddHistoricalEventTimelineIndex1700000000005 } from '../../../src/database/migrations/1700000000005-AddHistoricalEventTimelineIndex';
import { CreateAccessSessions1700000000002 } from '../../../src/database/migrations/1700000000002-CreateAccessSessions';
import { AddAuditRequestIdIndex1700000000003 } from '../../../src/database/migrations/1700000000003-AddAuditRequestIdIndex';

export interface TestDatabaseTarget {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];

// Integration tests insert and delete rows, so they may only ever touch a
// dedicated, local database whose name ends in _test.
export function assertSafeTestDatabase(
  database: string,
  host: string,
  developmentDatabase?: string,
): void {
  if (!/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(
      `Refusing to run integration tests: database "${database}" is not a dedicated test database (name must end in _test)`,
    );
  }

  if (developmentDatabase && database === developmentDatabase) {
    throw new Error(
      `Refusing to run integration tests: "${database}" is the configured application database`,
    );
  }

  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(
      `Refusing to run integration tests against non-local host "${host}"`,
    );
  }
}

// Connection details come from the environment (DB_* as in .env); only the
// database name is overridden, by TEST_DB_NAME (default qaryati_test).
export function resolveTestDatabase(
  env: NodeJS.ProcessEnv = process.env,
): TestDatabaseTarget {
  const database = env.TEST_DB_NAME ?? 'qaryati_test';
  const host = env.DB_HOST ?? '127.0.0.1';

  assertSafeTestDatabase(database, host, env.DB_DATABASE);

  const missing = ['DB_PORT', 'DB_USERNAME', 'DB_PASSWORD'].filter(
    (key) => !env[key],
  );
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  }

  return {
    host,
    port: Number(env.DB_PORT),
    username: env.DB_USERNAME as string,
    password: env.DB_PASSWORD as string,
    database,
  };
}

// Same list and order as AppModule, so a database migrated by the API (all
// eight) can also be migrated down and up by these tests.
export const TEST_MIGRATIONS = [
  CreateTables1700000000000,
  SeedGovernorates1700000000001,
  AddPopulationReviewColumns1700000000002,
  AddGeographyIndexesAndVersion1700000000003,
  AddHistoryUpdatedBy1700000000004,
  AddHistoricalEventTimelineIndex1700000000005,
  CreateAccessSessions1700000000002,
  AddAuditRequestIdIndex1700000000003,
];

// Reverts the newest executed migrations until `name` itself is reverted.
// A fixed number of undo steps is not enough: two migrations share timestamps
// with P3 ones, and a database migrated before they existed has them appended
// after V6 instead of in timestamp order.
export async function undoMigrationsThrough(
  ds: DataSource,
  name: string,
): Promise<void> {
  for (let step = 0; step <= TEST_MIGRATIONS.length; step++) {
    const executed: { name: string }[] = await ds.query(
      'SELECT name FROM migrations',
    );
    if (!executed.some((m) => m.name === name)) return;
    await ds.undoLastMigration();
  }
  throw new Error(`Migration ${name} could not be reverted`);
}

// Opens the test database and double-checks, on the live connection, that it
// really is the intended one before anything is run.
export async function createTestDataSource(
  entities: DataSourceOptions['entities'] = [],
): Promise<DataSource> {
  // dotenv never overrides variables that are already set.
  loadDotenv({ path: resolve(__dirname, '../../../.env'), quiet: true });

  const target = resolveTestDatabase();
  const dataSource = new DataSource({
    type: 'postgres',
    ...target,
    entities,
    migrations: TEST_MIGRATIONS,
    migrationsRun: false,
    synchronize: false,
  });

  await dataSource.initialize();

  const [{ current_database: actual }] = await dataSource.query(
    'SELECT current_database()',
  );
  if (actual !== target.database) {
    await dataSource.destroy();
    throw new Error(
      `Connected to "${actual}" but expected "${target.database}"; aborting`,
    );
  }

  return dataSource;
}
