const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { Client } = require('pg');
const argon2 = require('argon2');
const { JwtService } = require('@nestjs/jwt');
const newman = require('newman');
const root = path.resolve(__dirname, '..');
const uiMode = process.argv.includes('--serve');
const allowed = new Set([
  '--serve',
  '--allow-test-writes',
  '--pagination-evidence',
  '--timing-evidence',
  '--jwt-temporal-evidence',
  '--verification-evidence',
]);
let reportOutput;
// Report output helpers: filesystem-only; no infrastructure or credentials.
function createReportOutput(kind, filename) {
  const parent = path.join(root, '.tmp', 'validation');
  for (const directory of [path.dirname(parent), parent]) {
    try {
      fs.mkdirSync(directory, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error(
        'Report output requires ordinary repository directories.',
      );
  }
  if (
    fs.realpathSync(parent) !==
    path.join(fs.realpathSync(root), '.tmp', 'validation')
  )
    throw new Error('Report output escaped the repository.');
  const directory = path.join(parent, kind + '-' + crypto.randomUUID());
  fs.mkdirSync(directory, { mode: 0o700 });
  return Object.freeze({ directory, file: path.join(directory, filename) });
}
function writeReportOutput(output, result) {
  if (
    fs.lstatSync(output.directory).isSymbolicLink() ||
    fs.realpathSync(output.directory) !==
      path.join(
        fs.realpathSync(root),
        '.tmp',
        'validation',
        path.basename(output.directory),
      )
  )
    throw new Error('Report directory changed or escaped the repository.');
  const data = JSON.stringify(result, null, 2) + '\n';
  const descriptor = fs.openSync(output.file, 'wx', 0o600);
  try {
    fs.writeFileSync(descriptor, data);
  } catch (error) {
    fs.closeSync(descriptor);
    fs.unlinkSync(output.file);
    throw error;
  }
  fs.closeSync(descriptor);
}
// End report output helpers.
if (!process.argv.includes('--allow-test-writes')) {
  console.error(
    'Explicit --allow-test-writes is required. No database or application was started.',
  );
  process.exit(1);
}
if (process.argv.slice(2).some((arg) => !allowed.has(arg))) {
  console.error(
    'Only --serve, --allow-test-writes, --pagination-evidence and --timing-evidence are supported. External URLs/databases are never accepted.',
  );
  process.exit(1);
}
const pgBin =
  process.env.QARYATI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin';
const binary = (name) =>
  path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : ''));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (file) =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const preserved = ['.env', 'docs/Pull Reques']
  .map((name) => path.join(root, name))
  .filter(fs.existsSync)
  .map((file) => ({ file, hash: hash(file) }));
let clusterRoot,
  directory,
  pg,
  api,
  db,
  owner,
  phase = 'initialization',
  result,
  failed = false;
let databaseVerified = false;
let interrupted = false,
  abortRun;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    interrupted = true;
    abortRun?.();
  });
const ensure = (ok, message) => {
  if (!ok) throw new Error(message);
};
const checkpoint = () => ensure(!interrupted, 'Execution interrupted.');
const exited = (child) =>
  !child || child.exitCode !== null || child.signalCode !== null;
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function connect(config, database) {
  const client = new Client({
    ...config,
    database,
    connectionTimeoutMillis: 1000,
  });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}
async function privateUiPassword() {
  ensure(
    process.stdin.isTTY,
    '--serve requires an interactive terminal for a hidden disposable password.',
  );
  process.stdout.write(
    'Choose a new disposable ADMIN password (12-128 characters; hidden): ',
  );
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => {
      process.stdin.removeListener('data', read);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const read = (chunk) => {
      for (const character of String(chunk)) {
        if (character === '\u0003') {
          finish();
          interrupted = true;
          reject(new Error('Interrupted.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          finish();
          if (value.length < 12 || value.length > 128)
            reject(new Error('Password length must be 12-128.'));
          else resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b')
          value = value.slice(0, -1);
        else if (character >= ' ' && value.length < 129) value += character;
      }
    };
    process.stdin.on('data', read);
  });
}
async function main() {
  reportOutput = createReportOutput('postman', 'newman-results.json');
  ensure(
    fs.existsSync(binary('initdb')),
    'Preinstalled PostgreSQL tools required; no shared-database fallback.',
  );
  ensure(
    fs.existsSync(path.join(root, 'dist/main.js')),
    'Build first with npm.cmd run build.',
  );
  const pgPort = await freePort(),
    apiPort = await freePort();
  const password = crypto.randomBytes(32).toString('hex');
  const adminPassword = uiMode
    ? await privateUiPassword()
    : crypto.randomBytes(24).toString('hex');
  const jwtSecret = crypto.randomBytes(48).toString('hex');
  const database = 'qaryati_postman_' + crypto.randomBytes(8).toString('hex');
  clusterRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-postman-'));
  directory = path.join(clusterRoot, 'data');
  const passwordFile = path.join(clusterRoot, 'initial-password');
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  phase = 'independent cluster initialization';
  try {
    const init = spawnSync(
      binary('initdb'),
      [
        '-D',
        directory,
        '-U',
        'qaryati_postman_owner',
        '--auth=scram-sha-256',
        '--pwfile=' + passwordFile,
        '--encoding=UTF8',
        '--locale=C',
        '--no-instructions',
      ],
      { stdio: 'ignore', windowsHide: true, timeout: 60000 },
    );
    ensure(init.status === 0, 'Disposable PostgreSQL initialization failed.');
  } finally {
    fs.unlinkSync(passwordFile);
  }
  pg = spawn(
    binary('postgres'),
    ['-D', directory, '-h', '127.0.0.1', '-p', String(pgPort)],
    { stdio: 'ignore', windowsHide: true },
  );
  const config = {
    host: '127.0.0.1',
    port: pgPort,
    user: 'qaryati_postman_owner',
    password,
  };
  for (let attempt = 0; attempt < 80; attempt++) {
    checkpoint();
    ensure(pg.exitCode === null, 'Owned PostgreSQL exited.');
    try {
      owner = await connect(config, 'postgres');
      break;
    } catch {}
    await pause(200);
  }
  ensure(owner, 'Owned PostgreSQL readiness failed.');
  const identity = (
    await owner.query("SELECT current_setting('data_directory') AS directory")
  ).rows[0];
  ensure(
    fs.realpathSync(identity.directory).toLowerCase() ===
      fs.realpathSync(directory).toLowerCase(),
    'Isolation mismatch: refusing writes.',
  );
  await owner.query('CREATE DATABASE ' + database);
  await owner.end();
  owner = undefined;
  db = await connect(config, database);
  const verified = (
    await db.query(
      "SELECT current_database() AS name,current_setting('data_directory') AS directory",
    )
  ).rows[0];
  ensure(
    verified.name === database &&
      fs.realpathSync(verified.directory).toLowerCase() ===
        fs.realpathSync(directory).toLowerCase(),
    'Database identity mismatch.',
  );
  databaseVerified = true;
  phase = 'owned backend startup';
  // Explicit allowlist: no inherited DB_*, DATABASE_URL, proxy, rate or .env settings.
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
  Object.assign(env, {
    NODE_ENV: 'test',
    DB_RUN_MIGRATIONS: 'true',
    DB_HOST: '127.0.0.1',
    DB_PORT: String(pgPort),
    DB_USERNAME: config.user,
    DB_PASSWORD: password,
    DB_DATABASE: database,
    JWT_SECRET: jwtSecret,
    PORT: String(apiPort),
    LOGIN_RATE_LIMIT: '5',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
  });
  // Empty disposable working directory prevents ConfigModule from reading project .env.
  api = spawn(process.execPath, [path.join(root, 'dist/main.js')], {
    cwd: clusterRoot,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  const base = 'http://127.0.0.1:' + apiPort + '/api/v1';
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    checkpoint();
    ensure(api.exitCode === null, 'Owned backend startup failed.');
    try {
      if ((await fetch(base + '/users')).status === 401) {
        ready = true;
        break;
      }
    } catch {}
    await pause(200);
  }
  ensure(ready, 'Owned backend readiness failed.');
  await pause(300);
  ensure(api.exitCode === null, 'Owned backend failed to bind.');
  phase = 'owned fixtures';
  const tag = crypto.randomBytes(8).toString('hex'),
    email = 'bootstrap_' + tag + '@example.test';
  const passwordHash = await argon2.hash(adminPassword, {
    type: argon2.argon2id,
  });
  const admin = (
    await db.query(
      "INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,'ADMIN',true) RETURNING id",
      ['bootstrap_' + tag, email, passwordHash],
    )
  ).rows[0];
  const source = (
    await db.query(
      "INSERT INTO source(title,source_type) VALUES('Disposable Postman fixture','OTHER') RETURNING id",
    )
  ).rows[0];
  const village = (
    await db.query(
      "INSERT INTO village(slug,name_ar,governorate_id) SELECT $1,'Postman fixture',id FROM governorate ORDER BY id LIMIT 1 RETURNING id",
      ['postman-' + tag],
    )
  ).rows[0];
  const prerequisites = {
    base_url: base,
    isolated_test_base_url: base,
    test_environment: 'isolated-disposable',
    allow_test_writes: 'true',
    admin_email: email,
    admin_password: adminPassword,
    fixture_village_id: String(village.id),
    fixture_source_id: String(source.id),
    nonexistent_record_id: '9223372036854775807',
    nonexistent_user_id: '9223372036854775807',
  };
  if (uiMode) {
    console.log(
      JSON.stringify(
        {
          mode: 'Postman UI',
          verifiedIsolatedDatabase: true,
          configuration: {
            ...prerequisites,
            admin_password:
              'Enter the disposable password you just chose; never export it.',
          },
          instructions:
            'Import the existing collection and blank environment. Enter these local values, run ALL folders once in order, script timeout >=75000 ms, Keep variable values OFF. Expired JWT is skipped unless provided. Audit DB checks are CLI-only. Press Ctrl+C here to stop and remove this owned cluster. Session expires in 15 minutes.',
        },
        null,
        2,
      ),
    );
    phase = 'Postman UI session';
    for (let n = 0; n < 1800 && !interrupted; n++) await pause(500);
    result = {
      mode: 'Postman UI',
      status: 'NOT_EXECUTED_BY_CLI',
      requests: null,
      assertions: null,
      auditChecks: 'NOT EXECUTED: UI displays its own results.',
    };
    return;
  }
  const jwt = new JwtService({
    secret: jwtSecret,
    signOptions: { algorithm: 'HS256' },
  });
  const expired = jwt.sign({
    sub: String(admin.id),
    role: 'ADMIN',
    iat: Math.floor(Date.now() / 1000) - 1000,
    exp: Math.floor(Date.now() / 1000) - 100,
  });
  const collectionFile = path.join(
    root,
    'postman/Qaryati_API_Tests.postman_collection.json',
  );
  const collection = JSON.parse(fs.readFileSync(collectionFile, 'utf8'));
  const environment = JSON.parse(
    fs.readFileSync(
      path.join(root, 'postman/Qaryati_Local.postman_environment.json'),
      'utf8',
    ),
  );
  const values = { ...prerequisites, expired_token: expired };
  for (const variable of environment.values)
    if (variable.key in values) variable.value = values[variable.key];
  const expectedRequests = collection.item.reduce(
    (n, folder) => n + (folder.item?.length || 0),
    0,
  );
  phase = 'paced Postman regression';
  console.log(
    'Running isolated regression with the unchanged 5 requests / 60 seconds login policy; intentional waits take about 2-3 minutes.',
  );
  let lastProgress = Date.now();
  const summary = await new Promise((resolve, reject) => {
    const run = newman.run(
      {
        collection,
        environment,
        reporters: [],
        timeoutRequest: 15000,
        timeoutScript: 75000,
        timeout: 420000,
        bail: true,
      },
      (error, summary) =>
        error
          ? reject(
              new Error(
                'Newman execution failed; no raw secret-bearing error retained.',
              ),
            )
          : resolve(summary),
    );
    abortRun = () => run.abort();
    run.on('request', () => {
      if (Date.now() - lastProgress > 25000) {
        console.log(
          'Isolated regression is progressing; request bodies and credentials are not logged.',
        );
        lastProgress = Date.now();
      }
    });
  });
  abortRun = undefined;
  checkpoint();
  const executions = summary.run.executions;
  const completed = executions.filter((execution) => execution.response);
  const assertions = executions.flatMap(
    (execution) => execution.assertions || [],
  );
  const skippedAssertions = assertions.filter(
    (assertion) => assertion.skipped,
  ).length;

  const successfulMutations = completed.filter((execution) => {
    const p = execution.request.url.getPath(),
      method = execution.request.method;
    return (
      (method === 'POST' &&
        (p === '/api/v1/users' ||
          /^\/api\/v1\/villages\/[^/]+\/(names|name-origins)$/.test(p)) &&
        execution.response.code === 201) ||
      (method === 'PATCH' &&
        /^\/api\/v1\/(users\/[^/]+\/(role|status)|verification\/(village-names|name-origins)\/[^/]+\/status)$/.test(
          p,
        ) &&
        execution.response.code === 200)
    );
  });
  result = {
    status: 'FAIL',
    tool: 'Newman ' + require('newman/package.json').version,
    expectedRequests,
    requests: completed.length,
    skippedRequests: expectedRequests - completed.length,
    assertions: summary.run.stats.assertions.total,
    passedAssertions:
      summary.run.stats.assertions.total -
      summary.run.stats.assertions.failed -
      skippedAssertions,
    failedAssertions: summary.run.stats.assertions.failed,
    skippedAssertions,
    failures: summary.run.failures.map((failure) => ({
      request: failure.source?.name || 'execution',
      test: failure.error?.test || 'script/network error',
      type: failure.error?.name || 'Error',
    })),
    auditChecks: {
      status: 'NOT_EXECUTED',
      reason: 'All collection requests must pass first.',
    },
  };
  ensure(
    result.failures.length === 0 &&
      completed.length === expectedRequests &&
      skippedAssertions === 0,
    'Postman regressions failed; see sanitized request/test names.',
  );
  phase = 'isolated audit verification';
  const audits = (
    await db.query(
      'SELECT user_id,entity_type,entity_id,action,old_value,new_value,request_id,created_at FROM audit_log ORDER BY id',
    )
  ).rows;
  let checks = 0;
  let persistenceChecks = 0;
  const check = (ok, message) => {
    ensure(ok, message);
    checks++;
  };
  for (const execution of successfulMutations) {
    const rid = execution.response.headers.get('X-Request-Id');
    const rows = audits.filter((row) => row.request_id === rid);
    check(
      rows.length === 1,
      'A successful mutation lacks exactly one correlated audit row.',
    );
    const row = rows[0],
      p = execution.request.url.getPath(),
      body = execution.response.json();
    const creating = execution.request.method === 'POST';
    const review = p.startsWith('/api/v1/verification/');

    const villageRecordCreation =
      creating && /^\/api\/v1\/villages\/[^/]+\/(names|name-origins)$/.test(p);

    const entityType = villageRecordCreation
      ? p.endsWith('/names')
        ? 'VillageName'
        : 'NameOrigin'
      : review
        ? p.includes('/village-names/')
          ? 'VillageName'
          : 'NameOrigin'
        : 'AppUser';

    const action = creating
      ? 'CREATE'
      : review
        ? body.dataStatus === 'REJECTED'
          ? 'REJECT'
          : 'VERIFY'
        : 'UPDATE';
    const token = execution.request.headers
      .get('Authorization')
      .replace(/^Bearer /, '');
    const actor = jwt.verify(token).sub;
    check(
      String(row.user_id) === actor &&
        String(row.entity_id) === String(body.id) &&
        row.entity_type === entityType &&
        row.action === action,
      'Audit actor/entity/action mismatch.',
    );

    const allowed = villageRecordCreation
      ? entityType === 'VillageName'
        ? [
            'id',
            'villageId',
            'name',
            'language',
            'nameType',
            'periodFrom',
            'periodTo',
            'sourceId',
            'dataStatus',
            'createdBy',
            'createdAt',
            'updatedAt',
            'verifiedBy',
            'verifiedAt',
            'version',
          ]
        : [
            'id',
            'villageId',
            'meaning',
            'explanation',
            'sourceId',
            'dataStatus',
            'createdBy',
            'createdAt',
            'updatedAt',
            'verifiedBy',
            'verifiedAt',
            'version',
          ]
      : creating
        ? ['role', 'enabled']
        : review
          ? ['dataStatus', 'verifiedBy', 'verifiedAt']
          : p.endsWith('/role')
            ? ['role']
            : ['enabled'];

    check(
      Object.keys(row.new_value || {}).length === allowed.length &&
        Object.keys(row.new_value || {}).every((key) => allowed.includes(key)),
      'Unexpected audit payload fields.',
    );
    check(
      creating
        ? row.old_value === null
        : Object.keys(row.old_value || {}).every((key) =>
            allowed.includes(key),
          ),
      'Unexpected old-value audit fields.',
    );
    check(
      row.created_at instanceof Date &&
        /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(row.request_id),
      'Audit timestamp/request ID invalid.',
    );
    for (const key of allowed)
      check(
        row.new_value[key] === body[key],
        'Audit resulting state mismatch.',
      );
    if (review) {
      const table =
        entityType === 'VillageName' ? 'village_name' : 'name_origin';
      const [stored] = (
        await db.query(
          'SELECT data_status,verified_by,verified_at,version FROM ' +
            table +
            ' WHERE id=$1',
          [String(body.id)],
        )
      ).rows;
      const requested = JSON.parse(execution.request.body.raw).status;
      ensure(
        stored &&
          stored.data_status === requested &&
          stored.data_status === body.dataStatus &&
          String(stored.verified_by) === actor &&
          String(stored.verified_by) === String(body.verifiedBy) &&
          stored.verified_at instanceof Date &&
          stored.verified_at.toISOString() === body.verifiedAt &&
          BigInt(stored.version) === BigInt(body.version),
        'Stored verification state does not match the requested decision and HTTP response.',
      );
      persistenceChecks++;
    }
  }

  check(
    audits.length === successfulMutations.length,
    'Unexpected extra/missing audit records.',
  );
  const primary = (
    await db.query(
      'SELECT role,enabled,password_hash FROM app_user WHERE id=$1',
      [admin.id],
    )
  ).rows[0];
  check(
    primary.role === 'ADMIN' &&
      primary.enabled === true &&
      primary.password_hash === passwordHash,
    'Primary disposable bootstrap ADMIN changed.',
  );
  const self = completed.find(
    (execution) =>
      execution.item.name === 'Setup: create disposable self-management ADMIN',
  );
  if (self) {
    const id = self.response.json().id;
    const fixture = (
      await db.query('SELECT role,enabled FROM app_user WHERE id=$1', [id])
    ).rows[0];
    check(
      String(id) !== String(admin.id) &&
        fixture.role === 'ADMIN' &&
        fixture.enabled === true,
      'Self-management ADMIN safety failed.',
    );
  }
  const execution = (name) => {
    const found = completed.find((entry) => entry.item.name === name);
    ensure(found, 'Required quality scenario was not executed.');
    return found;
  };
  const created = execution('Create user').response.json();
  const before = execution('Original ADMIN JWT before role change');
  const after = execution('Original ADMIN JWT after demotion');
  const update = execution('Update user role');
  const originalHeader = before.request.headers.get('Authorization');
  const originalClaims = jwt.verify(originalHeader.replace(/^Bearer /, ''));
  const storedUser = (
    await db.query('SELECT role,enabled FROM app_user WHERE id=$1', [
      String(created.id),
    ])
  ).rows[0];
  ensure(
    originalHeader === after.request.headers.get('Authorization') &&
      originalClaims.role === 'ADMIN' &&
      originalClaims.sub === String(created.id) &&
      String(created.id) !== String(admin.id) &&
      before.response.code === 200 &&
      after.response.code === 403 &&
      before.request.url.getPath() === '/api/v1/users' &&
      after.request.url.getPath() === '/api/v1/users' &&
      update.response.json().role === 'EDITOR' &&
      storedUser.role === 'EDITOR' &&
      storedUser.enabled === true &&
      completed.indexOf(before) < completed.indexOf(update) &&
      completed.indexOf(update) < completed.indexOf(after),
    'Stale JWT before/after authorization evidence is incomplete.',
  );
  const duplicateName = execution('Duplicate username with unique email');
  const nameBody = JSON.parse(duplicateName.request.body.raw);
  const nameAbsent = (
    await db.query(
      'SELECT count(*)::integer AS count FROM app_user WHERE email=$1',
      [nameBody.email],
    )
  ).rows[0].count;
  ensure(
    duplicateName.response.code === 409 &&
      nameBody.username === created.username &&
      nameBody.email !== created.email &&
      nameAbsent === 0,
    'Duplicate username was not independently tested with an unused email.',
  );
  const duplicateEmail = execution('Duplicate email with unique username');
  const emailBody = JSON.parse(duplicateEmail.request.body.raw);
  const emailAbsent = (
    await db.query(
      'SELECT count(*)::integer AS count FROM app_user WHERE username=$1',
      [emailBody.username],
    )
  ).rows[0].count;
  ensure(
    duplicateEmail.response.code === 409 &&
      emailBody.email === created.email &&
      emailBody.username !== created.username &&
      emailAbsent === 0,
    'Duplicate email was not independently tested with an unused username.',
  );
  ensure(
    persistenceChecks === 6,
    'Not all six verification decisions were read back from PostgreSQL.',
  );
  const failures = summary.run.failures.map((failure) => ({
    request: failure.source?.name || 'execution',
    test: failure.error?.test || 'script/network error',
    type: failure.error?.name || 'Error',
  }));
  result = {
    status:
      failures.length === 0 &&
      completed.length === expectedRequests &&
      skippedAssertions === 0
        ? 'PASS'
        : 'FAIL',
    tool: 'Newman ' + require('newman/package.json').version,
    expectedRequests,
    requests: completed.length,
    skippedRequests: expectedRequests - completed.length,
    assertions: summary.run.stats.assertions.total,
    passedAssertions:
      summary.run.stats.assertions.total -
      summary.run.stats.assertions.failed -
      skippedAssertions,
    failedAssertions: summary.run.stats.assertions.failed,
    skippedAssertions,
    failures,
    auditChecks: {
      status: 'PASS',
      assertions: checks,
      records: audits.length,
      create: audits.filter((row) => row.action === 'CREATE').length,
      update: audits.filter((row) => row.action === 'UPDATE').length,
      review: audits.filter((row) => ['VERIFY', 'REJECT'].includes(row.action))
        .length,
    },
    qualityEvidence: {
      staleJwt: {
        status: 'PASS',
        endpoint: '/api/v1/users',
        originalClaim: 'ADMIN',
        storedRole: 'EDITOR',
        beforeStatus: 200,
        afterStatus: 403,
        originalTokenReused: true,
        actorDistinctFromBootstrap: true,
      },
      duplicateUsernameOnly: 'PASS',
      duplicateEmailOnly: 'PASS',
      verificationReadBack: {
        status: 'PASS',
        records: persistenceChecks,
        source:
          'SELECT from actual village_name/name_origin rows after HTTP execution',
        fields: ['data_status', 'verified_by', 'verified_at', 'version'],
      },
      credentials:
        'Recursive exported response-script checks reject credential keys and known runtime values; only successful login root access_token is permitted.',
    },
    loginPolicy: { limit: 5, windowMs: 60000, relaxed: false },
    collectionSha256: hash(collectionFile),
    environmentSha256: hash(
      path.join(root, 'postman/Qaryati_Local.postman_environment.json'),
    ),
    executions: completed.map((execution) => ({
      name: execution.item.name,
      status: execution.response.code,
      passed: (execution.assertions || []).filter(
        (assertion) => !assertion.error && !assertion.skipped,
      ).length,
      failed: (execution.assertions || []).filter(
        (assertion) => assertion.error,
      ).length,
      skipped: (execution.assertions || []).filter(
        (assertion) => assertion.skipped,
      ).length,
    })),
  };
  for (const variable of environment.values)
    if (/password|token|secret/i.test(variable.key)) variable.value = '';
  ensure(
    result.status === 'PASS',
    'Postman regressions failed; see sanitized request/test names.',
  );
}
(async () => {
  try {
    await main();
  } catch (error) {
    failed = true;
    result = {
      ...(result || {}),
      status: 'FAIL',
      failure: {
        phase,
        type: error.name || 'Error',
        message:
          typeof error.message === 'string' &&
          /^(Postman regressions|A successful mutation|Audit |Unexpected |Primary disposable|Self-management|Execution interrupted|Preinstalled|Build first|Disposable|Owned |Isolation mismatch|Database identity|Newman execution|--serve|Password length)/.test(
            error.message,
          )
            ? error.message
            : 'Execution failed; raw errors omitted to prevent credential disclosure.',
      },
    };
  }
  if (db) await db.end().catch(() => {});
  if (owner) await owner.end().catch(() => {});
  let apiStopped = exited(api);
  if (api && !apiStopped) {
    api.kill();
    for (let n = 0; n < 60 && !exited(api); n++) await pause(100);
    apiStopped = exited(api);
  }
  let pgStopped = exited(pg);
  if (pg && !pgStopped) {
    const stop = spawnSync(
      binary('pg_ctl'),
      ['-D', directory, '-m', 'fast', '-w', '-t', '15', 'stop'],
      { stdio: 'ignore', windowsHide: true, timeout: 20000 },
    );
    pgStopped = stop.status === 0;
  }
  let removed = !clusterRoot;
  if (clusterRoot && apiStopped && pgStopped) {
    const target = fs.realpathSync(clusterRoot),
      parent = fs.realpathSync(os.tmpdir());
    if (
      path.dirname(target).toLowerCase() === parent.toLowerCase() &&
      path.basename(target).startsWith('qaryati-postman-')
    ) {
      fs.rmSync(target, { recursive: true, force: true });
      removed = true;
    }
  }
  const unchanged = preserved.every(
    (entry) => fs.existsSync(entry.file) && hash(entry.file) === entry.hash,
  );
  result = {
    date: new Date().toISOString(),
    ...result,
    isolation: {
      ownedPostgresProcess: true,
      postgresLoopbackOnly: true,
      apiRequestsUseLoopback: true,
      dataDirectoryAndDatabaseVerified: databaseVerified,
      sharedDatabaseConnected: false,
    },
    cleanup: {
      backendStopped: apiStopped,
      postgresStopped: pgStopped,
      temporaryFilesRemoved: removed,
      preservedFilesUnchanged: unchanged,
    },
    privacy:
      'No request/response bodies, passwords, JWTs, signing keys, credentials or populated environments retained.',
  };
  if (!apiStopped || !pgStopped || !removed || !unchanged) {
    result.status = 'FAIL';
    failed = true;
  }
  if (reportOutput) {
    try {
      writeReportOutput(reportOutput, result);
      console.log('New report: ' + path.relative(root, reportOutput.file));
    } catch {
      result.status = 'FAIL';
      failed = true;
      console.error(
        'Report could not be saved exclusively; cleanup has already run.',
      );
    }
  }
  console.log(JSON.stringify(result, null, 2));
  if (failed) process.exitCode = 1;
})();
