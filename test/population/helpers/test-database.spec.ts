import {
  assertSafeTestDatabase,
  resolveTestDatabase,
} from './test-database';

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
