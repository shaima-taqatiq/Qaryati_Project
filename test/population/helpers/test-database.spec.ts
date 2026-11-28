import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertSafeTestDatabase,
  loadTestEnv,
  resolveTestDatabase,
} from './test-database';

describe('integration-test .env loading', () => {
  const keys = ['QARYATI_ENV_PROBE_FILE', 'QARYATI_ENV_PROBE_SET'];
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'qaryati-env-'));
    for (const key of keys) delete process.env[key];
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const key of keys) delete process.env[key];
  });

  it('loads file values but never overrides variables already set', () => {
    const file = join(dir, '.env');
    writeFileSync(
      file,
      'QARYATI_ENV_PROBE_FILE=from-file\nQARYATI_ENV_PROBE_SET=from-file\n',
    );
    process.env.QARYATI_ENV_PROBE_SET = 'from-environment';

    loadTestEnv(file);

    expect(process.env.QARYATI_ENV_PROBE_FILE).toBe('from-file');
    expect(process.env.QARYATI_ENV_PROBE_SET).toBe('from-environment');
  });

  it('accepts a missing .env file', () => {
    expect(() => loadTestEnv(join(dir, 'absent.env'))).not.toThrow();
  });
});

const env = (over: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  DB_HOST: '127.0.0.1',
  DB_PORT: '5433',
  DB_USERNAME: 'u',
  DB_PASSWORD: 'p',
  DB_DATABASE: 'qaryati',
  ...over,
});

describe('integration-test database safeguards', () => {
  it('defaults to the dedicated qaryati_test database', () => {
    expect(resolveTestDatabase(env()).database).toBe('qaryati_test');
  });

  it('refuses the application database', () => {
    expect(() =>
      resolveTestDatabase(env({ TEST_DB_NAME: 'qaryati' })),
    ).toThrow(/not a dedicated test database/);
  });

  it.each(['postgres', 'qaryati_testing', 'Qaryati_test', 'x;drop_test', ''])(
    'refuses the name "%s"',
    (name) => {
      expect(() => assertSafeTestDatabase(name, '127.0.0.1')).toThrow();
    },
  );

  it('refuses a test database that equals DB_DATABASE', () => {
    expect(() =>
      resolveTestDatabase(
        env({ TEST_DB_NAME: 'qaryati_test', DB_DATABASE: 'qaryati_test' }),
      ),
    ).toThrow(/configured application database/);
  });

  it('refuses a non-local host', () => {
    expect(() =>
      resolveTestDatabase(env({ DB_HOST: 'db.example.com' })),
    ).toThrow(/non-local host/);
  });

  it('requires connection settings to come from the environment', () => {
    expect(() => resolveTestDatabase(env({ DB_PASSWORD: '' }))).toThrow(
      /DB_PASSWORD/,
    );
  });
});
