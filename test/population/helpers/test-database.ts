import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { parseEnv } from 'util';
import { DataSource, DataSourceOptions } from 'typeorm';

import '../../../src/common/config/postgres-types';
import { CreateTables1700000000000 } from '../../../src/database/migrations/1700000000000-CreateTables';
import { SeedGovernorates1700000000001 } from '../../../src/database/migrations/1700000000001-SeedGovernorates';
import { AddPopulationReviewColumns1700000000002 } from '../../../src/database/migrations/1700000000002-AddPopulationReviewColumns';
import { AddGeographyIndexesAndVersion1700000000003 } from '../../../src/database/migrations/1700000000003-AddGeographyIndexesAndVersion';
import { AddHistoryUpdatedBy1700000000004 } from '../../../src/database/migrations/1700000000004-AddHistoryUpdatedBy';
import { AddHistoricalEventTimelineIndex1700000000005 } from '../../../src/database/migrations/1700000000005-AddHistoricalEventTimelineIndex';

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

// Node's own .env parser instead of the undeclared dotenv package. Assigning
// through process.env (not process.loadEnvFile) keeps it visible inside Jest's
// sandboxed environment. Variables that are already set win; a missing file
// is fine.
export function loadTestEnv(
  file = resolve(__dirname, '../../../.env'),
): void {
  if (!existsSync(file)) return;
  for (const [key, value] of Object.entries(
    parseEnv(readFileSync(file, 'utf8')),
  ))
    process.env[key] ??= value;
}

export const TEST_MIGRATIONS = [
  CreateTables1700000000000,
  SeedGovernorates1700000000001,
  AddPopulationReviewColumns1700000000002,
  AddGeographyIndexesAndVersion1700000000003,
  AddHistoryUpdatedBy1700000000004,
  AddHistoricalEventTimelineIndex1700000000005,
];

// Opens the test database and double-checks, on the live connection, that it
// really is the intended one before anything is run.
export async function createTestDataSource(
  entities: DataSourceOptions['entities'] = [],
): Promise<DataSource> {
  loadTestEnv();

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
