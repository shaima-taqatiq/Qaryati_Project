const { test } = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const safety = require('../../scripts/local-runtime/safety.cjs');
const {
  root,
  hash,
  validateConfig,
  verifyBaseline,
  readonlyIdentity,
  appEnvironment,
} = safety;
function configuration() {
  const directory = path.join(
    process.env.LOCALAPPDATA,
    'Qaryati',
    'runtime-' + hash(fs.realpathSync(root)).slice(0, 12),
  );
  return {
    version: 1,
    repository: fs.realpathSync(root),
    directory,
    dataDirectory: path.join(directory, 'postgres'),
    installationId: 'a'.repeat(32),
    host: '127.0.0.1',
    database: 'qaryati_local_app',
    pgPort: 15432,
    apiPort: 13000,
    httpsPort: 15443,
    origin: 'https://localhost:15443',
    owner: { user: 'qaryati_local_owner', password: 'a'.repeat(96) },
    verifier: { user: 'qaryati_local_verify', password: 'b'.repeat(96) },
    app: { user: 'qaryati_local_app', password: 'c'.repeat(96) },
    jwtSecret: 'd'.repeat(96),
    csrfSecret: 'e'.repeat(96),
  };
}
void test('trusted baseline covers all 8 migrations and 14 source/SQL files', () => {
  const b = verifyBaseline();
  assert.equal(b.entries.length, 14);
  assert.equal(b.registration.length, 8);
});
void test('altered source is rejected against Git without editing a migration', () => {
  const original = fs.readFileSync;
  try {
    fs.readFileSync = function (file, ...args) {
      const result = original.call(fs, file, ...args);
      if (
        String(file) ===
        path.join(root, 'src/database/migrations/1700000000000-CreateTables.ts')
      )
        return Buffer.concat([
          Buffer.from(result),
          Buffer.from('\n// unexpected'),
        ]);
      return result;
    };
    assert.throws(() => verifyBaseline(), /checksum/);
  } finally {
    fs.readFileSync = original;
  }
});
void test('registered verified source loads all migrations without executing SQL', () => {
  assert.deepEqual(
    safety.migrationClasses().map((x) => x.name),
    verifyBaseline().registration,
  );
});
void test('valid isolated configuration accepted', () => {
  assert.equal(validateConfig(configuration()).database, 'qaryati_local_app');
});
for (const [label, change] of [
  ['original database', (c) => (c.database = 'qaryati')],
  ['external host', (c) => (c.host = '192.168.1.50')],
  ['localhost alias', (c) => (c.host = 'localhost')],
  ['unsafe port', (c) => (c.pgPort = 5432.5)],
  ['duplicate ports', (c) => (c.apiPort = c.pgPort)],
  ['other repository', (c) => (c.repository = os.tmpdir())],
  ['other data directory', (c) => (c.dataDirectory = os.tmpdir())],
  ['superuser app name', (c) => (c.app.user = 'postgres')],
  ['short credential', (c) => (c.app.password = 'short')],
  ['same secrets', (c) => (c.csrfSecret = c.jwtSecret)],
  ['HTTP Origin', (c) => (c.origin = 'http://localhost:15443')],
  ['unknown installation', (c) => (c.installationId = 'unknown')],
])
  void test('rejects ' + label, () => {
    const c = configuration();
    change(c);
    assert.throws(() => validateConfig(c));
  });
void test('runtime environment preserves production policy and ignores ambient database overrides', () => {
  const env = appEnvironment(configuration());
  assert.equal(env.DB_DATABASE, 'qaryati_local_app');
  assert.equal(env.DB_RUN_MIGRATIONS, 'false');
  assert.equal(env.LOGIN_RATE_LIMIT, '5');
  assert.equal(env.LOGIN_RATE_LIMIT_WINDOW_MS, '60000');
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.APP_HOST, '127.0.0.1');
  assert.equal(env.QARYATI_ISOLATED_TESTS, undefined);
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.BROWSER_AUTH_ALLOW_LOCAL_HTTP, undefined);
  assert.equal(env.BROWSER_AUTH_TRUSTED_PROXIES, '127.0.0.1');
});
void test('identity failure executes only read-only transaction and rolls back before any write', async () => {
  const queries = [];
  const fake = {
    query: async (sql) => {
      queries.push(sql);
      if (sql.startsWith('SELECT'))
        return { rows: [{ database: 'qaryati', username: 'unexpected' }] };
      return { rows: [] };
    },
  };
  await assert.rejects(
    readonlyIdentity(fake, configuration()),
    /identity rejected/,
  );
  assert.equal(queries[0], 'BEGIN READ ONLY');
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.equal(
    queries.some((q) =>
      /^(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT)/.test(q),
    ),
    false,
  );
});
void test('bootstrap CLI without explicit approval rejects before opening database', () => {
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(
    process.execPath,
    [path.join(root, 'scripts/local-runtime/cli.cjs'), 'bootstrap-admin'],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /stopped safely/);
  assert.doesNotMatch(r.stderr, /password|hash|stack/i);
});
