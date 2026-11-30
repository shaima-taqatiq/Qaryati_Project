const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const req = createRequire(path.join(root, 'package.json'));
const frontend = path.join(root, 'frontend');
const args = process.argv.slice(2);
const interactiveDemo = args.includes('--interactive-demo');
const k6Mode = args.includes('--k6');
const k6Binary = process.env.QARYATI_TEST_K6;
if (
  args.some(
    (x) =>
      ![
        '--preflight-only',
        '--allow-test-writes',
        '--interactive-demo',
        '--k6',
      ].includes(x),
  ) ||
  new Set(args).size !== args.length ||
  (interactiveDemo && k6Mode) ||
  (!args.includes('--preflight-only') && !args.includes('--allow-test-writes'))
) {
  console.error('Explicit --allow-test-writes required; no resources created.');
  process.exit(2);
}
const programFiles = process.env.ProgramFiles || 'C:/Program Files';
const pgBin =
  process.env.QARYATI_TEST_PG_BIN ||
  path.join(programFiles, 'PostgreSQL/17/bin');
const openssl =
  process.env.QARYATI_TEST_OPENSSL ||
  path.join(programFiles, 'Git/usr/bin/openssl.exe');
const chrome =
  process.env.QARYATI_TEST_CHROME ||
  path.join(programFiles, 'Google/Chrome/Application/chrome.exe');
function run(exe, argv, options = {}) {
  const r = spawnSync(exe, argv, {
    windowsHide: true,
    timeout: 60000,
    stdio: 'pipe',
    ...options,
  });
  if (r.error || r.status !== 0)
    throw new Error('Required subprocess failed: ' + path.basename(exe));
  return r;
}
try {
  if (process.platform !== 'win32') throw new Error('Windows runner only');
  if (interactiveDemo && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw new Error('Interactive demo requires a visible local terminal');
  if (
    k6Mode &&
    (!k6Binary || !path.isAbsolute(k6Binary) || !fs.statSync(k6Binary).isFile())
  )
    throw new Error(
      'Set QARYATI_TEST_K6 to an already installed absolute k6 executable path',
    );
  for (const file of [
    openssl,
    chrome,
    ...['initdb.exe', 'postgres.exe', 'pg_ctl.exe'].map((x) =>
      path.join(pgBin, x),
    ),
    path.join(root, 'dist/main.js'),
    path.join(frontend, 'dist/index.html'),
  ]) {
    if (!path.isAbsolute(file) || !fs.statSync(file).isFile())
      throw new Error('Missing prerequisite');
  }
  req('pg');
  req('argon2');
  require.resolve('@playwright/test', { paths: [frontend] });
  for (const p of [path.join(root, '.tmp'), path.join(root, '.tmp/validation')])
    if (
      fs.existsSync(p) &&
      (!fs.lstatSync(p).isDirectory() || fs.lstatSync(p).isSymbolicLink())
    )
      throw new Error('Unsafe report parent');
} catch (e) {
  console.error('Preflight rejected: ' + e.message);
  process.exit(2);
}
if (args.includes('--preflight-only')) {
  console.log('PASS: prerequisites available; no resources created.');
  process.exit(0);
}
const { Client } = req('pg'),
  argon2 = req('argon2');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
const reportParent = path.join(root, '.tmp/validation');
fs.mkdirSync(reportParent, { recursive: true });
if (
  fs.realpathSync(reportParent) !==
  path.join(fs.realpathSync(root), '.tmp', 'validation')
)
  throw new Error('Unsafe report path');
const report = fs.mkdtempSync(path.join(reportParent, 'frontend-integration-'));
const temp = fs.mkdtempSync(
  path.join(os.tmpdir(), 'qaryati-frontend-isolated-'),
);
const data = path.join(temp, 'data');
let pg,
  api,
  db,
  server,
  runner,
  identityVerified = false,
  failed = false;
const result = {
  startedAt: new Date().toISOString(),
  scope: 'Real React + NestJS + isolated PostgreSQL + Chrome HTTPS',
  checks: [],
  cleanup: {},
  reportDirectory: report,
};
const check = (ok, name) => {
  result.checks.push({ name, status: ok ? 'PASS' : 'FAIL' });
  if (!ok) throw new Error(name);
};
const owned = (exe, argv, options = {}) => {
  const c = spawn(exe, argv, {
    windowsHide: true,
    stdio: 'ignore',
    ...options,
  });
  c.on('error', () => {});
  return c;
};
const stopped = (c) => !c || c.exitCode !== null || c.signalCode !== null;
async function demoPassword() {
  process.stdout.write(
    'Choose a disposable demo password (12–128 characters, hidden): ',
  );
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(inputDeadline);
      process.stdin.off('data', read);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      error ? reject(error) : resolve(value);
    };
    const inputDeadline = setTimeout(
      () => finish(new Error('Demo password entry expired')),
      60000,
    );
    const read = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\u0003') return finish(new Error('Demo cancelled'));
        if (ch === '\r' || ch === '\n')
          return finish(
            value.length < 12 || value.length > 128
              ? new Error('Password length must be 12–128')
              : undefined,
          );
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ' && value.length < 129) value += ch;
      }
    };
    process.stdin.on('data', read);
  });
}
function startOwnedPostgres(port) {
  pg = true;

  const start = spawnSync(
    path.join(pgBin, 'pg_ctl.exe'),
    [
      '-D', data,
      '-l', path.join(temp, 'postgres-startup.log'),
      '-o', '-h 127.0.0.1 -p ' + String(port),
      '-w', '-t', '30', 'start',
    ],
    {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 40000,
    },
  );

  if (start.status !== 0) {
    throw new Error('Owned PostgreSQL startup failed');
  }
}
async function main() {
  const [pgPort, apiPort, tlsPort] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
  ]);
  const password = crypto.randomBytes(32).toString('hex'),
    database = 'qaryati_test',
    user = 'frontend_test_owner';
  const pw = path.join(temp, 'pg-password');
  fs.writeFileSync(pw, password, { mode: 0o600, flag: 'wx' });
  try {
    run(path.join(pgBin, 'initdb.exe'), [
      '-D',
      data,
      '-U',
      user,
      '--auth=scram-sha-256',
      '--pwfile=' + pw,
      '--encoding=UTF8',
      '--locale=C',
      '--no-instructions',
    ]);
  } finally {
    fs.unlinkSync(pw);
  }
  startOwnedPostgres(pgPort);
  const connection = {
    host: '127.0.0.1',
    port: pgPort,
    user,
    password,
    connectionTimeoutMillis: 1000,
  };
  for (let n = 0; n < 100; n++) {
    const c = new Client({ ...connection, database: 'postgres' });
    try {
      await c.connect();
      db = c;
      break;
    } catch {
      await c.end().catch(() => {});
      await pause(100);
    }
  }
  if (!db) throw new Error('Owned cluster not ready');
  const same = (directory) =>
    fs.realpathSync(directory).toLowerCase() ===
    fs.realpathSync(data).toLowerCase();
  check(
    same(
      (await db.query("SELECT current_setting('data_directory') AS directory"))
        .rows[0].directory,
    ),
    'Owned cluster verified before CREATE DATABASE',
  );
  await db.query('CREATE DATABASE ' + database);
  await db.end();
  db = new Client({ ...connection, database });
  await db.connect();
  const identity = (
    await db.query(
      "SELECT current_database() AS database,current_setting('data_directory') AS directory",
    )
  ).rows[0];
  check(
    identity.database === database && same(identity.directory),
    'Disposable database and cluster identity verified before application startup',
  );
  identityVerified = true;
  const baseURL = 'https://qaryati.test:' + tlsPort;
  const env = {};
  for (const k of [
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
    if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, {
    NODE_ENV: 'test',
    DB_RUN_MIGRATIONS: 'true',
    QARYATI_ISOLATED_TESTS: 'true',
    DB_HOST: '127.0.0.1',
    DB_PORT: String(pgPort),
    DB_USERNAME: user,
    DB_PASSWORD: password,
    DB_DATABASE: database,
    JWT_SECRET: crypto.randomBytes(48).toString('hex'),
    PORT: String(apiPort),
    LOGIN_RATE_LIMIT: interactiveDemo || k6Mode ? '5' : '300',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    BROWSER_AUTH_ENABLED: 'true',
    BROWSER_AUTH_TRUSTED_ORIGINS: baseURL,
    BROWSER_AUTH_CSRF_SECRET: crypto.randomBytes(48).toString('hex'),
    BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1',
  });
  api = owned(process.execPath, [path.join(root, 'dist/main.js')], {
    cwd: temp,
    env,
  });
  let ready = false;
  for (let n = 0; n < 200; n++) {
    if (stopped(api)) throw new Error('Isolated backend exited');
    try {
      if (
        (await fetch('http://127.0.0.1:' + apiPort + '/api/v1/users'))
          .status === 401
      ) {
        ready = true;
        break;
      }
    } catch {}
    await pause(100);
  }
  check(
    ready,
    'Actual NestJS build ready after migrations on isolated database only',
  );
  const fixturePassword = interactiveDemo
      ? await demoPassword()
      : crypto.randomBytes(24).toString('base64url'),

  hash = await argon2.hash(fixturePassword, { type: argon2.argon2id });
  const seedFile = path.join(root, 'tests/performance/p3-seed.sql');

  check(
    identityVerified && database === 'qaryati_test',
    'Verified isolated P3 database before seeding',
  );

  run(path.join(pgBin, 'psql.exe'), [
    '-h', '127.0.0.1',
    '-p', String(pgPort),
    '-U', user,
    '-d', database,
    '-v', 'ON_ERROR_STOP=1',
    '-v', 'bench_password_hash=' + hash,
    '-f', seedFile,
  ], {
    env: { ...env, PGPASSWORD: password },
  });

  const p3Villages = await db.query(
    "SELECT id, slug FROM village WHERE slug LIKE 'k6-p3-%' ORDER BY id"
  );

  check(
    p3Villages.rows.length === 201,
    'P3 fixture villages verified',
  );

  const bigVillage = p3Villages.rows.find(
    (v) => v.slug === 'k6-p3-201'
  );

  const villageIds = p3Villages.rows
    .filter((v) => v.slug !== 'k6-p3-201')
    .map((v) => v.id)
    .join(',');
  const users = {};
  for (const role of [
    'ADMIN',
    'EDITOR',
    'VERIFIER',
    'VIEWER',
    'SECOND_ADMIN',
    'DISABLED',
  ]) {
    const tag =
        'ui_' +
        role.toLowerCase() +
        '_' +
        crypto.randomBytes(4).toString('hex'),
      email = tag + '@example.test';
    const r = await db.query(
      'INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,$4,$5) RETURNING id::text AS id',
      [
        tag,
        email,
        hash,
        role === 'SECOND_ADMIN'
          ? 'ADMIN'
          : role === 'DISABLED'
            ? 'VIEWER'
            : role,
        role !== 'DISABLED',
      ],
    );
    users[role] = {
      id: r.rows[0].id,
      username: tag,
      email,
      password: fixturePassword,
    };
  }
  for (let n = 0; n < 21; n++) {
    const tag = 'page_' + n + '_' + crypto.randomBytes(4).toString('hex');
    await db.query(
      "INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,'VIEWER',true)",
      [tag, tag + '@example.test', hash],
    );
  }
  const source = (
    await db.query(
      "INSERT INTO source(title,source_type) VALUES('Isolated UI validation','OTHER') RETURNING id",
    )
  ).rows[0];
  const village = (
    await db.query(
      "INSERT INTO village(slug,name_ar,name_en,governorate_id) SELECT $1,'قرية الاختبار','Integration village',id FROM governorate ORDER BY id LIMIT 1 RETURNING id",
      ['ui-' + crypto.randomBytes(6).toString('hex')],
    )
  ).rows[0];
  const name = (
    await db.query(
      "INSERT INTO village_name(village_id,name,name_type,source_id) VALUES($1,'Integration name','SPELLING',$2) RETURNING id::text AS id",
      [village.id, source.id],
    )
  ).rows[0];
  const origin = (
    await db.query(
      "INSERT INTO name_origin(village_id,meaning,source_id) VALUES($1,'Integration origin',$2) RETURNING id::text AS id",
      [village.id, source.id],
    )
  ).rows[0];
  const verifierVillage = (
    await db.query(
      "INSERT INTO village(slug,name_ar,name_en,governorate_id) SELECT $1,'بيانات اختبار معزولة','Isolated VERIFIER fixture',id FROM governorate ORDER BY id LIMIT 1 RETURNING id::text AS id",
      ['verifier-fixture-' + crypto.randomBytes(6).toString('hex')],
    )
  ).rows[0];
  const verifierName = (
    await db.query(
      "INSERT INTO village_name(village_id,name,name_type,source_id) VALUES($1,'Isolated approval fixture','SPELLING',$2) RETURNING id::text AS id,version::text AS version",
      [verifierVillage.id, source.id],
    )
  ).rows[0];
  const verifierOrigin = (
    await db.query(
      "INSERT INTO name_origin(village_id,meaning,source_id) VALUES($1,'Isolated rejection fixture',$2) RETURNING id::text AS id,version::text AS version",
      [verifierVillage.id, source.id],
    )
  ).rows[0];
  run(openssl, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '1',
    '-nodes',
    '-keyout',
    path.join(temp, 'key.pem'),
    '-out',
    path.join(temp, 'cert.pem'),
    '-subj',
    '/CN=qaryati.test',
    '-addext',
    'subjectAltName=DNS:qaryati.test,IP:127.0.0.1',
  ]);
  const key = fs.readFileSync(path.join(temp, 'key.pem')),
    cert = fs.readFileSync(path.join(temp, 'cert.pem'));
  const spki = crypto
    .createHash('sha256')
    .update(
      crypto.createPublicKey(cert).export({ type: 'spki', format: 'der' }),
    )
    .digest('base64');
  server = https.createServer({ key, cert }, (incoming, response) => {
    if (incoming.headers.host !== 'qaryati.test:' + tlsPort) {
      response.writeHead(403);
      response.end();
      return;
    }
    const url = new URL(incoming.url, baseURL);
    if (url.pathname.startsWith('/api/')) {
      const upstream = http.request(
        {
          host: '127.0.0.1',
          port: apiPort,
          path: incoming.url,
          method: incoming.method,
          headers: {
            ...incoming.headers,
            'x-forwarded-proto': 'https',
            'x-forwarded-for': '127.0.0.1',
          },
        },
        (r) => {
          response.writeHead(r.statusCode, r.headers);
          r.pipe(response);
        },
      );
      upstream.on('error', () => {
        response.writeHead(502);
        response.end();
      });
      incoming.pipe(upstream);
      return;
    }
    let file;
    try {
      file = path.resolve(
        frontend,
        'dist',
        '.' +
          decodeURIComponent(
            url.pathname === '/' ? '/index.html' : url.pathname,
          ),
      );
    } catch {
      response.writeHead(400);
      response.end();
      return;
    }
    const dist = path.join(frontend, 'dist');
    if (
      !file.startsWith(dist + path.sep) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile()
    ) {
      response.writeHead(404);
      response.end();
      return;
    }
    const types = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.jpg': 'image/jpeg',
    };
    response.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((r) => server.listen(tlsPort, '127.0.0.1', r));
  if (interactiveDemo) {
    const { chromium } = require(
      require.resolve('playwright', { paths: [frontend] }),
    );
    const browser = await chromium.launch({
      executablePath: chrome,
      headless: false,
      args: [
        '--ignore-certificate-errors-spki-list=' + spki,
        '--host-resolver-rules=MAP qaryati.test 127.0.0.1',
        '--no-proxy-server',
      ],
    });
    const readline = require('node:readline/promises');
    const terminal = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      await (await browser.newPage()).goto(baseURL);
      console.log(
        'ISOLATED FIXTURES ONLY — no Palestinian facts or permanent records.',
      );
      console.log('Open application: ' + baseURL);
      for (const role of ['ADMIN', 'EDITOR', 'VERIFIER', 'VIEWER'])
        console.log(role + ': ' + users[role].email);
      console.log(
        'Use the hidden disposable password you entered. Choose Isolated VERIFIER fixture.',
      );
      console.log(
        'Certificate SPKI is pinned in this dedicated browser only; OS trust is unchanged.',
      );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9 * 60 * 1000);
      try {
        await terminal.question(
          'Press Enter after the discussion to close and clean up (maximum nine minutes). ',
          { signal: controller.signal },
        );
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        clearTimeout(timer);
      }
      result.manualDemo = {
        prepared: true,
        automatedAssertionsExecuted: false,
        outcome:
          'Operator-controlled demonstration; no manual outcomes asserted by the runner.',
      };
    } finally {
      terminal.close();
      await browser.close();
    }
    return;
  }
  if (k6Mode) {
    result.scope =
      'NestJS + isolated PostgreSQL + k6 authenticated domain writes';

    check(
      identityVerified && database === 'qaryati_test',
      'Verified isolated database before team writes'
    );

    const governorate = (
      await db.query(
        'SELECT id FROM governorate ORDER BY id LIMIT 1'
      )
    ).rows[0];

    check(
      Boolean(governorate && source && users.ADMIN),
      'Team write fixtures verified'
    );

    result.performance = {
      workload: 'Team authenticated domain writes',
      iterations: 50,
      virtualUsers: 5,
      modules: ['Village', 'Population', 'History'],
      productionClaim: false,
    };

    runner = owned(
      k6Binary,
      [
        'run',
        path.join(
          root,
          'tests/performance/team-authenticated-write.js'
        ),
      ],
      {
        cwd: root,
        stdio: ['ignore', 'inherit', 'inherit'],
        env: {
          ...env,
          QARYATI_K6_OWNED: 'true',
          QARYATI_K6_BASE: 'http://127.0.0.1:' + apiPort,
          QARYATI_K6_DATABASE: database,
          QARYATI_K6_EMAIL: users.ADMIN.email,
          QARYATI_K6_PASSWORD: fixturePassword,
          QARYATI_K6_TAG: crypto.randomBytes(10).toString('hex'),
          QARYATI_K6_SOURCE_ID: String(source.id),
          QARYATI_K6_GOVERNORATE_ID: String(governorate.id),
          QARYATI_K6_RESULTS: report,
        },
      }
    );

    check(
      (await new Promise((resolve) => {
        runner.once('exit', resolve);
        runner.once('error', () => resolve(-1));
      })) === 0,
      'Team authenticated write benchmark passed'
    );

    return;
  }
  const state = path.join(temp, 'private-fixtures.json');
  fs.writeFileSync(
    state,
    JSON.stringify({
      baseURL,
      spki,
      chrome,
      users,
      villageId: String(village.id),
      nameId: name.id,
      originId: origin.id,
      verifierVillageId: verifierVillage.id,
      verifierNameId: verifierName.id,
      verifierOriginId: verifierOrigin.id,
      report,
    }),
    { mode: 0o600, flag: 'wx' },
  );
  const childEnv = {
    ...process.env,
    QARYATI_E2E_STATE: state,
    QARYATI_E2E_REPORT: report,
  };
  runner = owned(
    process.execPath,
    [
      path.join(frontend, 'node_modules/@playwright/test/cli.js'),
      'test',
      '--config',
      path.join(frontend, 'playwright.integration.config.ts'),
    ],
    { cwd: frontend, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  runner.stdout.on('data', (b) => {
    output += b.toString();
    process.stdout.write(b);
  });
  runner.stderr.on('data', (b) => {
    output += b.toString();
    process.stderr.write(b);
  });
  const code = await new Promise((r) => runner.on('exit', r));
  // Test output is not persisted: assertion diagnostics may contain disposable credentials.
  check(code === 0, 'Real Chrome frontend integration tests passed');
  const rows = (
    await db.query(
      'SELECT entity_type,entity_id::text AS entity_id,action,request_id,old_value,new_value FROM audit_log ORDER BY id',
    )
  ).rows;
  for (const [entity, id, status, action] of [
    ['VillageName', verifierName.id, 'VERIFIED', 'VERIFY'],
    ['NameOrigin', verifierOrigin.id, 'REJECTED', 'REJECT'],
  ]) {
    const table = entity === 'VillageName' ? 'village_name' : 'name_origin';
    const stored = (
      await db.query(
        `SELECT data_status,verified_by::text AS actor,version FROM ${table} WHERE id=$1::bigint`,
        [id],
      )
    ).rows[0];
    const audit = rows.filter(
      (x) => x.entity_type === entity && x.entity_id === id,
    );
    check(
      stored.data_status === status &&
        stored.actor === users.VERIFIER.id &&
        BigInt(stored.version) ===
          BigInt(
            entity === 'VillageName'
              ? verifierName.version
              : verifierOrigin.version,
          ) +
            1n &&
        audit.length === 1 &&
        audit[0].action === action &&
        audit[0].old_value.dataStatus === 'PENDING' &&
        audit[0].new_value.dataStatus === status,
      `VERIFIER ${entity} decision, exact target, single version increment and single Audit persisted`,
    );
  }
  check(
    rows.some((x) => x.entity_id === name.id && x.action === 'VERIFY'),
    'Village name decision persisted with Audit',
  );
  check(
    rows.some((x) => x.entity_id === origin.id && x.action === 'VERIFY'),
    'Name origin decision persisted with Audit',
  );
  check(
    rows.every(
      (x) => typeof x.request_id === 'string' && x.request_id.length > 0,
    ),
    'Audit mutations carry Request IDs',
  );
  check(
    !/password|token|credential|cookie/i.test(JSON.stringify(rows)),
    'Persisted Audit metadata excludes credentials',
  );
  const snapshot = async () =>
    JSON.stringify(
      (
        await db.query(`
    SELECT 'user' AS kind,id::text AS id,role::text AS state,enabled::text AS flag FROM app_user
    UNION ALL SELECT 'name',id::text,data_status::text,version::text FROM village_name
    UNION ALL SELECT 'origin',id::text,data_status::text,version::text FROM name_origin
    UNION ALL SELECT 'audit',id::text,action::text,request_id FROM audit_log
    ORDER BY kind,id`)
      ).rows,
    );
  const beforeRestart = await snapshot();
  api.kill();
  for (let n = 0; n < 50 && !stopped(api); n++) await pause(100);
  check(stopped(api), 'Owned backend stopped before persistence restart');
  await db.end();
  db = undefined;
  run(path.join(pgBin, 'pg_ctl.exe'), [
    '-D',
    data,
    '-m',
    'fast',
    '-w',
    '-t',
    '15',
    'stop',
  ]);
  startOwnedPostgres(pgPort);
  for (let n = 0; n < 100; n++) {
    const c = new Client({ ...connection, database });
    try {
      await c.connect();
      db = c;
      break;
    } catch {
      await c.end().catch(() => {});
      await pause(100);
    }
  }
  if (!db) throw new Error('Owned cluster restart failed');
  const restartedIdentity = (
    await db.query(
      "SELECT current_database() AS database,current_setting('data_directory') AS directory",
    )
  ).rows[0];
  check(
    restartedIdentity.database === database &&
      same(restartedIdentity.directory),
    'Same owned database verified after PostgreSQL restart',
  );
  check(
    (await snapshot()) === beforeRestart,
    'Users, decisions, versions and Audit unchanged across real PostgreSQL restart',
  );
  api = owned(process.execPath, [path.join(root, 'dist/main.js')], {
    cwd: temp,
    env,
  });
  ready = false;
  for (let n = 0; n < 200; n++) {
    if (stopped(api)) throw new Error('Restarted backend exited');
    try {
      if (
        (await fetch('http://127.0.0.1:' + apiPort + '/api/v1/users'))
          .status === 401
      ) {
        ready = true;
        break;
      }
    } catch {}
    await pause(100);
  }
  check(
    ready,
    'NestJS restarted against the same persisted disposable database',
  );
  runner = owned(
    process.execPath,
    [
      path.join(frontend, 'node_modules/@playwright/test/cli.js'),
      'test',
      '--config',
      path.join(frontend, 'playwright.integration.config.ts'),
    ],
    {
      cwd: frontend,
      env: { ...childEnv, QARYATI_E2E_RESTART: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  runner.stdout.on('data', (b) => process.stdout.write(b));
  runner.stderr.on('data', (b) => process.stderr.write(b));
  check(
    (await new Promise((r) => runner.once('exit', r))) === 0,
    'Frontend reads persisted users, decisions and Audit after both service restarts',
  );
  result.database = {
    isolated: true,
    identityVerified,
    databaseName: database,
    fixtureUsers: 27,
    rateLimitProfile:
      'Explicit NODE_ENV=test + isolated flag + verified disposable database, 300/60 for workflow coverage; production policy unchanged',
  };
}
(async () => {
  const timer = setTimeout(() => {
    runner?.kill();
    api?.kill();
  }, 600000);
  timer.unref();
  try {
    await main();
  } catch (e) {
    failed = true;
    result.failure = String(e.message)
      .replace(/[^a-zA-Z0-9 .:+-]/g, '')
      .slice(0, 180);
    console.error('Integration validation stopped: ' + result.failure);
  }
  clearTimeout(timer);
  if (runner && !stopped(runner)) runner.kill();
  if (api && !stopped(api)) api.kill();
  for (let n = 0; n < 50 && !stopped(api); n++) await pause(100);
  if (server)
    await new Promise((r) => {
      server.closeAllConnections();
      server.close(r);
    });
  if (db) await db.end().catch(() => {});
  let pgStopped = !pg;
  if (pg && !pgStopped) {
    const stop = spawnSync(
      path.join(pgBin, 'pg_ctl.exe'),
      ['-D', data, '-m', 'fast', '-w', '-t', '15', 'stop'],
      { windowsHide: true, stdio: 'ignore', timeout: 20000 },
    );
    const status = spawnSync(path.join(pgBin, 'pg_ctl.exe'), ['-D', data, 'status'], { windowsHide: true, stdio: 'ignore', timeout: 10000 });
    pgStopped = status.status === 3;
  }
  let removed = false;
  if (stopped(api) && stopped(runner) && pgStopped) {
    const target = fs.realpathSync(temp);
    if (
      path.dirname(target).toLowerCase() ===
        fs.realpathSync(os.tmpdir()).toLowerCase() &&
      path.basename(target).startsWith('qaryati-frontend-isolated-')
    ) {
      try {
        fs.rmSync(target, { recursive: true });
        removed = true;
      } catch {}
    }
  }
  result.cleanup = {
    apiStopped: stopped(api),
    runnerStopped: stopped(runner),
    postgresStopped: pgStopped,
    ownedTemporaryDirectoryRemoved: removed,
  };
  result.finishedAt = new Date().toISOString();
  result.status = !failed && removed && pgStopped ? 'PASS' : 'FAIL';
  fs.writeFileSync(
    path.join(report, 'summary.json'),
    JSON.stringify(result, null, 2),
    { flag: 'wx' },
  );
  console.log('Sanitized report: ' + path.join(report, 'summary.json'));
  process.exitCode = result.status === 'PASS' ? 0 : 1;
})();
