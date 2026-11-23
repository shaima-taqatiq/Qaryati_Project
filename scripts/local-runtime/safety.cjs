const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const TRUSTED_COMMIT = 'f097ff9d5cf1bc1a765b08f7e382f2590e8a9b23';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const canonical = (value) => value.toString('utf8').replace(/\r\n/g, '\n');
function verifyBaseline() {
  const baseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'migration-baseline.json'), 'utf8'),
  );
  if (
    baseline.sourceCommit !== TRUSTED_COMMIT ||
    baseline.entries.length !== 14 ||
    baseline.registration.length !== 8
  )
    throw Error('Untrusted migration baseline');
  const names = execFileSync(
    'git',
    ['ls-tree', '-r', '--name-only', TRUSTED_COMMIT, 'src/database/migrations'],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  )
    .trim()
    .split('\n');
  if (
    JSON.stringify(names.sort()) !==
    JSON.stringify(baseline.entries.map((x) => x.file).sort())
  )
    throw Error('Baseline file set mismatch');
  const current = fs
    .readdirSync(path.join(root, 'src/database/migrations'))
    .filter((x) => x.endsWith('.ts'))
    .map((x) => 'src/database/migrations/' + x);
  const sql = fs
    .readdirSync(path.join(root, 'src/database/migrations/sql'))
    .filter((x) => x.endsWith('.sql'))
    .map((x) => 'src/database/migrations/sql/' + x);
  if (
    JSON.stringify([...current, ...sql].sort()) !== JSON.stringify(names.sort())
  )
    throw Error('Unapproved migration files');
  for (const entry of baseline.entries) {
    const original = execFileSync(
      'git',
      ['show', TRUSTED_COMMIT + ':' + entry.file],
      { cwd: root, windowsHide: true },
    );
    if (
      hash(canonical(original)) !== entry.sha256 ||
      hash(canonical(fs.readFileSync(path.join(root, entry.file)))) !==
        entry.sha256
    )
      throw Error('Migration checksum mismatch');
  }
  const originalModule = execFileSync(
    'git',
    ['show', TRUSTED_COMMIT + ':src/app.module.ts'],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  const registration = originalModule
    .match(/migrations: \[([\s\S]*?)\]/)[1]
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (JSON.stringify(registration) !== JSON.stringify(baseline.registration))
    throw Error('Migration ordering mismatch');
  return baseline;
}
function migrationClasses() {
  const baseline = verifyBaseline(),
    ts = require('typescript'),
    Module = require('node:module');
  const result = {};
  for (const entry of baseline.entries.filter((x) => x.file.endsWith('.ts'))) {
    const file = path.join(root, entry.file);
    // Execute only source checked against the pinned Git object, not stale dist files.
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2023,
        removeComments: true,
      },
    }).outputText;
    const instance = new Module(file, module);
    instance.filename = file;
    instance.paths = Module._nodeModulePaths(path.dirname(file));
    instance._compile(code, file);
    Object.assign(result, instance.exports);
  }
  return baseline.registration.map((name) => {
    if (typeof result[name] !== 'function')
      throw Error('Missing verified migration');
    return result[name];
  });
}
function ordinaryPath(target) {
  const full = path.resolve(target);
  let current = full;
  while (true) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error('Linked runtime path rejected');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return full;
}
function validateConfig(config) {
  if (
    config.version !== 1 ||
    config.repository !== fs.realpathSync(root) ||
    !/^[a-f0-9]{32}$/.test(config.installationId)
  )
    throw Error('Unknown runtime installation');
  if (config.host !== '127.0.0.1' || config.database !== 'qaryati_local_app')
    throw Error('Unsafe database target');
  if (
    !Number.isSafeInteger(config.pgPort) ||
    config.pgPort < 1024 ||
    config.pgPort > 65535
  )
    throw Error('Unsafe database port');
  for (const key of ['apiPort', 'httpsPort'])
    if (
      !Number.isSafeInteger(config[key]) ||
      config[key] < 1024 ||
      config[key] > 65535
    )
      throw Error('Unsafe service port');
  if (new Set([config.pgPort, config.apiPort, config.httpsPort]).size !== 3)
    throw Error('Conflicting service ports');
  const runtime = ordinaryPath(config.directory);
  const expected = path.join(
    process.env.LOCALAPPDATA || '',
    'Qaryati',
    'runtime-' + hash(fs.realpathSync(root)).slice(0, 12),
  );
  if (
    !process.env.LOCALAPPDATA ||
    runtime !== path.resolve(expected) ||
    ordinaryPath(config.dataDirectory) !== path.join(runtime, 'postgres')
  )
    throw Error('Runtime path identity mismatch');
  for (const [key, name] of [
    ['owner', 'qaryati_local_owner'],
    ['verifier', 'qaryati_local_verify'],
    ['app', 'qaryati_local_app'],
  ])
    if (
      config[key]?.user !== name ||
      typeof config[key].password !== 'string' ||
      config[key].password.length < 40
    )
      throw Error('Restricted credential configuration required');
  for (const key of ['jwtSecret', 'csrfSecret'])
    if (typeof config[key] !== 'string' || config[key].length < 64)
      throw Error('Missing independent secret');
  if (
    config.jwtSecret === config.csrfSecret ||
    config.origin !== 'https://localhost:' + config.httpsPort
  )
    throw Error('Unsafe security configuration');
  return config;
}
function connection(config, role) {
  return {
    host: config.host,
    port: config.pgPort,
    database: config.database,
    user: config[role].user,
    password: config[role].password,
    connectionTimeoutMillis: 3000,
  };
}
function dataSourceConnection(config, role) {
  const { user, connectionTimeoutMillis, ...options } = connection(
    config,
    role,
  );
  return {
    ...options,
    username: user,
    connectTimeoutMS: connectionTimeoutMillis,
  };
}
async function readonlyIdentity(client, config, role = 'verifier') {
  // This stage cannot write even if a future identity query is accidentally changed.
  await client.query('BEGIN READ ONLY');
  try {
    const row = (
      await client.query(
        "SELECT current_database() AS database,current_user AS username,current_setting('data_directory') AS directory,host(inet_server_addr()) AS address,inet_server_port() AS port,pg_is_in_recovery() AS recovery,current_setting('transaction_read_only') AS readonly",
      )
    ).rows[0];
    if (
      row.database !== config.database ||
      row.username !== config[role].user ||
      fs.realpathSync(row.directory).toLowerCase() !==
        fs.realpathSync(config.dataDirectory).toLowerCase() ||
      row.address !== '127.0.0.1' ||
      Number(row.port) !== config.pgPort ||
      row.recovery ||
      row.readonly !== 'on'
    )
      throw Error('Database identity rejected; no writes permitted');
    const marker = (
      await client.query(
        "SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()",
      )
    ).rows[0];
    if (marker.marker !== 'qaryati-local:' + config.installationId)
      throw Error('Database ownership marker mismatch');
  } finally {
    await client.query('ROLLBACK');
  }
}
async function verifyLedger(client, requireComplete = false) {
  const expected = verifyBaseline().registration;
  await client.query('BEGIN READ ONLY');
  try {
    const exists = (
      await client.query(
        "SELECT to_regclass('public.migrations') IS NOT NULL AS present",
      )
    ).rows[0].present;
    const rows = exists
      ? (await client.query('SELECT name FROM public.migrations ORDER BY id'))
          .rows
      : [];
    const names = rows.map((x) => x.name);
    if (
      new Set(names).size !== names.length ||
      names.some((x) => !expected.includes(x)) ||
      (requireComplete &&
        (names.length !== expected.length ||
          expected.some((x) => !names.includes(x))))
    )
      throw Error('Migration ledger is not approved');
    return {
      applied: names.length,
      pending: expected.filter((x) => !names.includes(x)),
    };
  } finally {
    await client.query('ROLLBACK');
  }
}
async function verifyDatabase(config, role = 'verifier', complete = false) {
  validateConfig(config);
  verifyBaseline();
  const { Client } = require('pg');
  const client = new Client({
    ...connection(config, role),
    options: '-c default_transaction_read_only=on',
  });
  try {
    await client.connect();
    await readonlyIdentity(client, config, role);
    return await verifyLedger(client, complete);
  } finally {
    await client.end().catch(() => {});
  }
}
function appEnvironment(config) {
  validateConfig(config);
  const env = {};
  for (const key of [
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'COMSPEC',
    'PATHEXT',
  ])
    if (process.env[key]) env[key] = process.env[key];
  return {
    ...env,
    NODE_ENV: 'production',
    APP_HOST: '127.0.0.1',
    PORT: String(config.apiPort),
    DB_HOST: '127.0.0.1',
    DB_PORT: String(config.pgPort),
    DB_DATABASE: config.database,
    DB_USERNAME: config.app.user,
    DB_PASSWORD: config.app.password,
    DB_RUN_MIGRATIONS: 'false',
    JWT_SECRET: config.jwtSecret,
    BROWSER_AUTH_ENABLED: 'true',
    BROWSER_AUTH_TRUSTED_ORIGINS: config.origin,
    BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1',
    BROWSER_AUTH_CSRF_SECRET: config.csrfSecret,
    LOGIN_RATE_LIMIT: '5',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
  };
}
module.exports = {
  root,
  hash,
  verifyBaseline,
  migrationClasses,
  ordinaryPath,
  validateConfig,
  connection,
  dataSourceConnection,
  readonlyIdentity,
  verifyLedger,
  verifyDatabase,
  appEnvironment,
};
