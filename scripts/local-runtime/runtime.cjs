const fs = require('node:fs'),
  path = require('node:path'),
  net = require('node:net'),
  crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { Client } = require('pg');
const safety = require('./safety.cjs');
const {
  root,
  hash,
  ordinaryPath,
  validateConfig,
  connection,
  verifyDatabase,
  verifyBaseline,
  migrationClasses,
} = safety;
const directory = () =>
  path.join(
    process.env.LOCALAPPDATA || '',
    'Qaryati',
    'runtime-' + hash(fs.realpathSync(root)).slice(0, 12),
  );
function run(exe, args, options = {}) {
  const r = spawnSync(exe, args, {
    windowsHide: true,
    stdio: 'pipe',
    timeout: 60000,
    ...options,
  });
  if (r.status !== 0 || r.error)
    throw Error('Local runtime subprocess failed: ' + path.basename(exe));
  return r;
}
function binaries() {
  const base = process.env.ProgramFiles || 'C:/Program Files';
  const pg =
    process.env.QARYATI_TEST_PG_BIN || path.join(base, 'PostgreSQL/17/bin');
  const openssl =
    process.env.QARYATI_TEST_OPENSSL ||
    path.join(base, 'Git/usr/bin/openssl.exe');
  for (const file of [
    ...['initdb', 'pg_ctl', 'pg_dump', 'pg_restore'].map((n) =>
      path.join(pg, n + '.exe'),
    ),
    openssl,
  ])
    if (
      !path.isAbsolute(file) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile()
    )
      throw Error('Missing local runtime prerequisite');
  return { pg, openssl };
}
function lockDown(target) {
  const sid = run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    '[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
  ])
    .stdout.toString()
    .trim();
  if (!/^S-1-5-\d+(?:-\d+)+$/.test(sid))
    throw Error('Windows identity unavailable');
  run('icacls.exe', [
    target,
    '/inheritance:r',
    '/grant:r',
    '*' + sid + ':(OI)(CI)F',
  ]);
  assertPrivateDirectory(target);
}
function assertPrivateDirectory(target) {
  const script = `$ErrorActionPreference='Stop'; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $acl=[System.IO.Directory]::GetAccessControl('${target.replaceAll("'", "''")}'); $rules=$acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]); if(-not $acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $sid -or $rules[0].AccessControlType -ne 'Allow'){exit 1}`;
  run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ]);
}
function readConfig() {
  const file = path.join(ordinaryPath(directory()), 'installation.json');
  if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink())
    throw Error('Initialize the isolated local runtime first');
  assertPrivateDirectory(directory());
  return validateConfig(JSON.parse(fs.readFileSync(file, 'utf8')));
}
function verifyBackup(file) {
  if (
    !file ||
    !path.isAbsolute(file) ||
    path.basename(file) !== 'backup-manifest.json'
  )
    throw Error('Verified recovery backup required');
  const manifest = JSON.parse(
    fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''),
  );
  if (
    manifest.source !== root.replaceAll('/', '\\') &&
    path.resolve(manifest.source) !== root
  )
    throw Error('Backup belongs to another workspace');
  if (!manifest.verified || manifest.fileCount !== manifest.entries.length)
    throw Error('Incomplete backup');
  const baseline = verifyBaseline();
  const { execFileSync } = require('node:child_process');
  const gitOptions = { cwd: root, encoding: 'utf8', windowsHide: true };
  if (
    typeof manifest.head !== 'string' ||
    !/^[a-f0-9]{40}$/.test(manifest.head)
  )
    throw Error('Invalid backup commit');
  try {
    if (
      execFileSync(
        'git',
        ['cat-file', '-t', manifest.head],
        gitOptions,
      ).trim() !== 'commit'
    )
      throw Error('Not a commit');
    execFileSync(
      'git',
      ['merge-base', '--is-ancestor', baseline.sourceCommit, manifest.head],
      gitOptions,
    );
  } catch {
    throw Error(
      'Backup commit is missing or does not descend from the trusted baseline',
    );
  }
  const tracked = execFileSync(
    'git',
    ['ls-tree', '-r', '-z', '--name-only', manifest.head],
    gitOptions,
  )
    .split('\0')
    .filter(Boolean);
  const saved = new Set(
    manifest.entries.map((x) => x.path.replaceAll('\\', '/')),
  );
  if (tracked.some((file) => !saved.has(file)))
    throw Error('Backup omits tracked source files');
  const snapshot = path.join(path.dirname(file), 'snapshot');
  for (const entry of manifest.entries) {
    const target = path.resolve(snapshot, entry.path);
    if (
      !target.startsWith(snapshot + path.sep) ||
      hash(fs.readFileSync(target)).toUpperCase() !== entry.sha256.toUpperCase()
    )
      throw Error('Recovery backup verification failed');
  }
  return hash(fs.readFileSync(file));
}
const port = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
function postgresStatus(config) {
  return spawnSync(
    path.join(binaries().pg, 'pg_ctl.exe'),
    ['-D', config.dataDirectory, 'status'],
    { windowsHide: true, stdio: 'ignore', timeout: 10000 },
  );
}
async function stopOwnedPostgres(config) {
  validateConfig(config);
  const status = postgresStatus(config);
  if (status.status !== 0) {
    if (fs.existsSync(path.join(config.dataDirectory, 'postmaster.pid')))
      throw Error('Unverified PostgreSQL PID file; refusing termination');
    return;
  }
  const client = new Client({
    host: '127.0.0.1',
    port: config.pgPort,
    database: 'postgres',
    user: config.setup.user,
    password: config.setup.password,
    options: '-c default_transaction_read_only=on',
    connectionTimeoutMillis: 3000,
  });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const row = (
      await client.query(
        "SELECT current_database() AS database,current_user AS username,current_setting('data_directory') AS directory,host(inet_server_addr()) AS address,inet_server_port() AS port,current_setting('transaction_read_only') AS readonly",
      )
    ).rows[0];
    if (
      row.database !== 'postgres' ||
      row.username !== config.setup.user ||
      row.address !== '127.0.0.1' ||
      Number(row.port) !== config.pgPort ||
      row.readonly !== 'on' ||
      fs.realpathSync(row.directory).toLowerCase() !==
        fs.realpathSync(config.dataDirectory).toLowerCase()
    )
      throw Error('Owned shutdown identity rejected');
    await client.query('ROLLBACK');
  } finally {
    await client.end().catch(() => {});
  }
  run(
    path.join(binaries().pg, 'pg_ctl.exe'),
    ['-D', config.dataDirectory, '-m', 'fast', '-w', '-t', '30', 'stop'],
    { stdio: 'ignore' },
  );
  if (
    postgresStatus(config).status === 0 ||
    fs.existsSync(path.join(config.dataDirectory, 'postmaster.pid'))
  )
    throw Error('Owned PostgreSQL did not stop');
}
async function startPostgres(config) {
  validateConfig(config);
  let startedHere = false;
  try {
    if (postgresStatus(config).status !== 0) {
      startedHere = true;
      run(
        path.join(binaries().pg, 'pg_ctl.exe'),
        [
          '-D',
          config.dataDirectory,
          '-l',
          path.join(config.directory, 'postgres.log'),
          '-o',
          `-h 127.0.0.1 -p ${config.pgPort}`,
          '-w',
          '-t',
          '30',
          'start',
        ],
        { stdio: 'ignore' },
      );
    }
    await verifyDatabase(config);
  } catch (error) {
    if (startedHere) await stopOwnedPostgres(config);
    throw error;
  }
}
async function initialize(backup) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA)
    throw Error('Windows local runtime required');
  verifyBaseline();
  const backupSha256 = verifyBackup(backup);
  const { pg, openssl } = binaries();
  const target = ordinaryPath(directory());
  if (fs.existsSync(target))
    throw Error(
      'Installation already exists; refusing duplicate initialization',
    );
  const ports = new Set();
  while (ports.size < 3) ports.add(await port());
  const [pgPort, apiPort, httpsPort] = ports;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.mkdirSync(target);
  lockDown(target);
  const secret = () => crypto.randomBytes(48).toString('hex');
  const config = {
    version: 1,
    repository: fs.realpathSync(root),
    directory: target,
    dataDirectory: path.join(target, 'postgres'),
    installationId: crypto.randomBytes(16).toString('hex'),
    host: '127.0.0.1',
    database: 'qaryati_local_app',
    pgPort,
    apiPort,
    httpsPort,
    origin: 'https://localhost:' + httpsPort,
    setup: { user: 'qaryati_local_setup', password: secret() },
    owner: { user: 'qaryati_local_owner', password: secret() },
    verifier: { user: 'qaryati_local_verify', password: secret() },
    app: { user: 'qaryati_local_app', password: secret() },
    jwtSecret: secret(),
    csrfSecret: secret(),
    backupSha256,
    createdAt: new Date().toISOString(),
  };
  validateConfig(config);
  // Exclusive marker preserves partial failures for inspection; never silently reset.
  fs.writeFileSync(
    path.join(target, 'installation.json'),
    JSON.stringify(config, null, 2),
    { flag: 'wx', mode: 0o600 },
  );
  let startupAttempted = false;
  try {
    const pw = path.join(target, 'initial-password');
    fs.writeFileSync(pw, config.setup.password, { flag: 'wx', mode: 0o600 });
    try {
      run(path.join(pg, 'initdb.exe'), [
        '-D',
        config.dataDirectory,
        '-U',
        config.setup.user,
        '--auth=scram-sha-256',
        '--pwfile=' + pw,
        '--encoding=UTF8',
        '--locale=C',
        '--no-instructions',
      ]);
    } finally {
      fs.unlinkSync(pw);
    }
    fs.appendFileSync(
      path.join(config.dataDirectory, 'postgresql.conf'),
      "\n# Private local runtime: do not write failing SQL or bound values to server logs.\nlog_statement = 'none'\nlog_min_error_statement = 'panic'\nlog_parameter_max_length_on_error = 0\n",
    );
    startupAttempted = true;
    run(
      path.join(pg, 'pg_ctl.exe'),
      [
        '-D',
        config.dataDirectory,
        '-l',
        path.join(target, 'postgres.log'),
        '-o',
        `-h 127.0.0.1 -p ${pgPort}`,
        '-w',
        '-t',
        '30',
        'start',
      ],
      { stdio: 'ignore' },
    );
    const client = new Client({
      host: '127.0.0.1',
      port: pgPort,
      database: 'postgres',
      user: config.setup.user,
      password: config.setup.password,
      connectionTimeoutMillis: 3000,
    });
    try {
      await client.connect();
      await client.query('BEGIN READ ONLY');
      const identity = (
        await client.query(
          "SELECT current_database() AS database,current_user AS username,current_setting('data_directory') AS directory,inet_server_port() AS port",
        )
      ).rows[0];
      if (
        identity.database !== 'postgres' ||
        identity.username !== config.setup.user ||
        Number(identity.port) !== pgPort ||
        fs.realpathSync(identity.directory).toLowerCase() !==
          fs.realpathSync(config.dataDirectory).toLowerCase()
      )
        throw Error('Fresh cluster identity rejected');
      await client.query('ROLLBACK');
      const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
      for (const key of ['owner', 'verifier', 'app'])
        await client.query(
          `CREATE ROLE ${config[key].user} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ${literal(config[key].password)}`,
        );
      await client.query(
        'GRANT pg_read_all_settings TO qaryati_local_verify,qaryati_local_owner',
      );
      await client.query(
        'CREATE DATABASE qaryati_local_app OWNER qaryati_local_owner',
      );
      await client.query(
        'COMMENT ON DATABASE qaryati_local_app IS ' +
          literal('qaryati-local:' + config.installationId),
      );
      await client.query(
        'REVOKE ALL ON DATABASE qaryati_local_app FROM PUBLIC',
      );
      await client.query(
        'GRANT CONNECT ON DATABASE qaryati_local_app TO qaryati_local_verify,qaryati_local_app',
      );
    } finally {
      await client.end().catch(() => {});
    }
    run(openssl, [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-days',
      '365',
      '-nodes',
      '-keyout',
      path.join(target, 'tls-key.pem'),
      '-out',
      path.join(target, 'tls-cert.pem'),
      '-subj',
      '/CN=Qaryati local application',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-addext',
      'basicConstraints=critical,CA:FALSE',
      '-addext',
      'extendedKeyUsage=serverAuth',
    ]);
    await verifyDatabase(config);
    return config;
  } catch (error) {
    let stopped = !startupAttempted;
    if (startupAttempted) {
      try {
        await stopOwnedPostgres(config);
        stopped = true;
      } catch {
        stopped = false;
      }
    }
    fs.writeFileSync(
      path.join(target, 'initialization-failure.json'),
      JSON.stringify(
        {
          date: new Date().toISOString(),
          postgresStopped: stopped,
          partialStatePreserved: true,
          credentialsLogged: false,
        },
        null,
        2,
      ),
      { flag: 'wx', mode: 0o600 },
    );
    if (!stopped)
      throw Error(
        'Partial initialization shutdown could not be verified; manual owned-resource review required',
      );
    throw error;
  }
}
async function migrate(config) {
  await verifyDatabase(config, 'verifier');
  await verifyDatabase(config, 'owner');
  const { DataSource } = require('typeorm');
  const db = new DataSource({
    type: 'postgres',
    ...safety.dataSourceConnection(config, 'owner'),
    migrations: migrationClasses(),
    migrationsRun: false,
    synchronize: false,
    migrationsTransactionMode: 'all',
    logging: false,
  });
  try {
    await db.initialize();
    await db.runMigrations({ transaction: 'all' });
    await db.transaction(async (manager) => {
      await manager.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await manager.query(
        'GRANT USAGE ON SCHEMA public TO qaryati_local_app,qaryati_local_verify',
      );
      await manager.query(
        'GRANT SELECT ON ALL TABLES IN SCHEMA public TO qaryati_local_verify',
      );
      await manager.query(
        'GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO qaryati_local_app',
      );
      await manager.query(
        'REVOKE INSERT,UPDATE,DELETE ON public.migrations FROM qaryati_local_app',
      );
      await manager.query(
        'REVOKE UPDATE,DELETE ON public.audit_log FROM qaryati_local_app',
      );
      await manager.query(
        'GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO qaryati_local_app',
      );
    });
  } finally {
    if (db.isInitialized) await db.destroy();
  }
  return verifyDatabase(config, 'verifier', true);
}
async function runtimePreflight(config) {
  const ledger = await verifyDatabase(config, 'verifier', true);
  const client = new Client({
    ...connection(config, 'app'),
    options: '-c default_transaction_read_only=on',
  });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const p = (
      await client.query(
        "SELECT rolsuper,rolcreatedb,rolcreaterole,has_schema_privilege(current_user,'public','CREATE') AS ddl,has_table_privilege(current_user,'audit_log','UPDATE') AS audit_update,has_table_privilege(current_user,'audit_log','DELETE') AS audit_delete FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (!p || Object.values(p).some(Boolean))
      throw Error('Application role is overprivileged');
    await client.query('ROLLBACK');
  } finally {
    await client.end().catch(() => {});
  }
  return ledger;
}
async function bootstrap(config, input) {
  await verifyDatabase(config, 'verifier', true);
  await verifyDatabase(config, 'owner', true);
  require('reflect-metadata');
  const { DataSource } = require('typeorm');
  const { AppUser } = require(
    path.join(root, 'dist/users/entities/app-user.entity.js'),
  );
  const { AuditLog } = require(
    path.join(root, 'dist/audit/entities/audit-log.entity.js'),
  );
  const { bootstrapInitialAdmin } = require(
    path.join(root, 'dist/users/bootstrap-initial-admin.js'),
  );
  const db = new DataSource({
    type: 'postgres',
    ...safety.dataSourceConnection(config, 'owner'),
    entities: [AppUser, AuditLog],
    synchronize: false,
    migrationsRun: false,
    logging: false,
  });
  try {
    await db.initialize();
    return await bootstrapInitialAdmin(db, input);
  } finally {
    if (db.isInitialized) await db.destroy();
  }
}
async function start(config) {
  await startPostgres(config);
  await runtimePreflight(config);
  if (
    !fs.existsSync(path.join(root, 'frontend/dist/index.html')) ||
    !fs.existsSync(path.join(root, 'dist/main.js'))
  )
    throw Error('Build both applications first');
  const guard = path.join(config.directory, 'application.lock');
  fs.writeFileSync(guard, JSON.stringify({ pid: process.pid }), {
    flag: 'wx',
    mode: 0o600,
  });
  const { createLocalHttps } = require('./https.cjs');
  let api, server;
  try {
    api = spawn(process.execPath, [path.join(root, 'dist/main.js')], {
      cwd: config.directory,
      env: safety.appEnvironment(config),
      windowsHide: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    api.once('error', () => {});
    let ready = false;
    for (let n = 0; n < 150; n++) {
      if (api.exitCode !== null) throw Error('Local backend stopped');
      try {
        if (
          (
            await fetch(
              'http://127.0.0.1:' +
                config.apiPort +
                '/api/v1/auth/browser/session',
            )
          ).status === 403
        ) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!ready) throw Error('Local backend readiness failed');
    server = createLocalHttps(config, path.join(root, 'frontend/dist'));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.httpsPort, '127.0.0.1', resolve);
    });
    console.log(
      'Qaryati local application: ' +
        config.origin +
        ' — certificate trust and first ADMIN require separate approval.',
    );
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
      process.once('message', (message) => {
        if (message === 'qaryati-stop') resolve();
      });
      api.once('exit', resolve);
    });
  } finally {
    if (server)
      await new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      });
    if (api && api.exitCode === null) {
      api.kill();
      await new Promise((r) => {
        api.once('exit', r);
        setTimeout(r, 5000).unref();
      });
    }
    fs.unlinkSync(guard);
    if (process.connected) process.disconnect();
  }
}
async function stop(config) {
  if (fs.existsSync(path.join(config.directory, 'application.lock')))
    throw Error(
      'Stop the foreground application with Ctrl+C first; refusing PID-based termination',
    );
  await stopOwnedPostgres(config);
}
async function backupDatabase(config) {
  await verifyDatabase(config, 'owner', true);
  const { pg } = binaries();
  const folder = path.join(config.directory, 'backups');
  fs.mkdirSync(folder, { recursive: true });
  const output = path.join(folder, 'database-' + crypto.randomUUID() + '.dump');
  const descriptor = fs.openSync(output, 'wx', 0o600);
  const passfile = path.join(config.directory, 'pgpass-' + crypto.randomUUID());
  fs.writeFileSync(
    passfile,
    `127.0.0.1:${config.pgPort}:${config.database}:${config.owner.user}:${config.owner.password}\n`,
    { flag: 'wx', mode: 0o600 },
  );
  let result;
  try {
    result = spawnSync(
      path.join(pg, 'pg_dump.exe'),
      [
        '-h',
        '127.0.0.1',
        '-p',
        String(config.pgPort),
        '-U',
        config.owner.user,
        '-d',
        config.database,
        '-Fc',
        '--no-password',
      ],
      {
        windowsHide: true,
        env: { ...safety.appEnvironment(config), PGPASSFILE: passfile },
        stdio: ['ignore', descriptor, 'pipe'],
        timeout: 120000,
      },
    );
  } finally {
    fs.closeSync(descriptor);
    fs.unlinkSync(passfile);
  }
  if (result.status !== 0) {
    fs.unlinkSync(output);
    throw Error('Owned database backup failed');
  }
  run(path.join(pg, 'pg_restore.exe'), ['--list', output]);
  fs.writeFileSync(
    output + '.json',
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        sha256: hash(fs.readFileSync(output)),
        database: config.database,
        installationId: config.installationId,
        restore:
          'Restore only into a separately verified new recovery cluster. Never restore over an existing database.',
      },
      null,
      2,
    ),
    { flag: 'wx' },
  );
  return output;
}
module.exports = {
  directory,
  assertPrivateDirectory,
  binaries,
  readConfig,
  verifyBackup,
  initialize,
  startPostgres,
  stopOwnedPostgres,
  migrate,
  runtimePreflight,
  bootstrap,
  start,
  stop,
  backupDatabase,
};
