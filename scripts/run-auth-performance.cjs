const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const sha = (f) =>
  crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const invariant = (ok, code) => {
  if (!ok) throw new Error(code);
};
function parseArgs(args) {
  invariant(
    args.every((a) =>
      ['--preflight-only', '--allow-test-writes'].includes(a),
    ) && new Set(args).size === args.length,
    'INVALID_ARGUMENTS',
  );
  invariant(
    args.includes('--preflight-only') || args.includes('--allow-test-writes'),
    'EXPLICIT_OPT_IN_REQUIRED',
  );
  return { preflight: args.includes('--preflight-only') };
}
function quantiles(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  return {
    samples: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    min: sorted[0],
    max: sorted.at(-1),
    mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
  };
}
function summarize(samples, durationMs, concurrency, expectedStatuses) {
  const statuses = {};
  for (const s of samples) statuses[s.status] = (statuses[s.status] || 0) + 1;
  return {
    requests: samples.length,
    concurrency,
    durationMs,
    requestsPerSecond: samples.length / (durationMs / 1000),
    statusDistribution: statuses,
    httpNon2xxRate:
      samples.filter((s) => s.status < 200 || s.status >= 300).length /
      Math.max(1, samples.length),
    unexpectedOutcomeRate:
      samples.filter((s) => !expectedStatuses.includes(s.status)).length /
      Math.max(1, samples.length),
    latencyMs: {
      successful: quantiles(
        samples
          .filter((s) => s.status >= 200 && s.status < 300)
          .map((s) => s.ms),
      ),
      rejected: quantiles(
        samples.filter((s) => s.status >= 400).map((s) => s.ms),
      ),
      byStatus: Object.fromEntries(
        Object.keys(statuses).map((status) => [
          status,
          quantiles(
            samples.filter((s) => s.status === Number(status)).map((s) => s.ms),
          ),
        ]),
      ),
    },
  };
}
function outputDirectory() {
  const parent = path.join(root, '.tmp', 'validation');
  for (const p of [path.dirname(parent), parent]) {
    fs.mkdirSync(p, { recursive: true });
    const st = fs.lstatSync(p);
    invariant(st.isDirectory() && !st.isSymbolicLink(), 'UNSAFE_REPORT_PARENT');
  }
  invariant(
    fs.realpathSync(parent) ===
      path.join(fs.realpathSync(root), '.tmp', 'validation'),
    'REPORT_PATH_ESCAPE',
  );
  const directory = path.join(
    parent,
    'auth-performance-' + crypto.randomUUID(),
  );
  fs.mkdirSync(directory, { mode: 0o700 });
  return directory;
}
function verifyLocalTarget(port, route) {
  invariant(
    Number.isInteger(port) && port >= 1 && port <= 65535,
    'INVALID_OWNED_PORT',
  );
  invariant(
    /^\/api\/v1\/(?:auth\/(?:login|logout|logout-all)|users\/(?:paginated\?size=20|[1-9][0-9]{0,18}))$/.test(
      route,
    ),
    'NON_ALLOWLISTED_ROUTE',
  );
}
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}
function lookupSQL() {
  const source = fs.readFileSync(
    path.join(root, 'src/auth/sessions/access-session.service.ts'),
    'utf8',
  );
  const match = source.match(/`(SELECT 1 FROM auth_session[\s\S]*?)`/);
  invariant(
    match && !match[1].includes('${') && !match[1].includes(';'),
    'SESSION_QUERY_CHANGED_REVIEW_REQUIRED',
  );
  return match[1];
}
function inputHashes() {
  const hashes = {};
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file);
      else hashes[path.relative(root, file).replaceAll('\\', '/')] = sha(file);
    }
  }
  for (const directory of ['src', 'dist']) walk(path.join(root, directory));
  for (const file of [
    'package.json',
    'package-lock.json',
    'scripts/run-auth-performance.cjs',
  ])
    hashes[file] = sha(path.join(root, file));
  return hashes;
}
function preflight() {
  invariant(process.platform === 'win32', 'WINDOWS_RUNNER_ONLY');
  const pgBin =
    process.env.QARYATI_TEST_PG_BIN ||
    path.join(
      process.env.ProgramFiles || 'C:/Program Files',
      'PostgreSQL',
      '17',
      'bin',
    );
  invariant(path.isAbsolute(pgBin), 'ABSOLUTE_PG_BIN_REQUIRED');
  for (const name of ['initdb', 'postgres', 'pg_ctl'])
    invariant(
      fs.existsSync(path.join(pgBin, name + '.exe')),
      'POSTGRES_TOOLS_MISSING',
    );
  for (const f of [
    'dist/app.module.js',
    'dist/main.js',
    'dist/auth/sessions/access-session.service.js',
    'dist/database/migrations/1700000000002-CreateAccessSessions.js',
  ])
    invariant(fs.existsSync(path.join(root, f)), 'BUILD_REQUIRED');
  for (const dep of ['pg', 'argon2', '@nestjs/core', '@nestjs/common'])
    require.resolve(dep);
  lookupSQL();
  return pgBin;
}
async function ownedBackend() {
  // Private IPC child only, not a configurable public load/DB target.
  invariant(typeof process.send === 'function', 'PRIVATE_IPC_CHILD_ONLY');
  const temp = process.cwd(),
    marker = JSON.parse(
      fs.readFileSync(path.join(temp, 'ownership.json'), 'utf8'),
    );
  invariant(
    path.dirname(fs.realpathSync(temp)).toLowerCase() ===
      fs.realpathSync(os.tmpdir()).toLowerCase() &&
      path.basename(temp).startsWith('qaryati-auth-perf-'),
    'UNOWNED_CHILD_DIRECTORY',
  );
  invariant(
    marker.nonce === process.env.QARYATI_BENCHMARK_NONCE &&
      marker.database === process.env.DB_DATABASE &&
      /^qaryati_perf_[a-f0-9]{16}$/.test(marker.database) &&
      process.env.DB_HOST === '127.0.0.1',
    'INVALID_CHILD_IDENTITY',
  );
  const { Client } = require('pg');
  const probe = new Client({
    host: '127.0.0.1',
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: marker.database,
    connectionTimeoutMillis: 2000,
  });
  await probe.connect();
  try {
    const {
      rows: [identity],
    } = await probe.query(
      "SELECT current_database() AS name,current_setting('data_directory') AS directory",
    );
    invariant(
      identity.name === marker.database &&
        fs.realpathSync(identity.directory).toLowerCase() ===
          fs.realpathSync(path.join(temp, 'data')).toLowerCase(),
      'CHILD_DATABASE_IDENTITY_MISMATCH',
    );
  } finally {
    await probe.end();
  }
  require('reflect-metadata');
  const { NestFactory } = require('@nestjs/core'),
    { ValidationPipe, BadRequestException } = require('@nestjs/common');
  const { AppModule } = require(path.join(root, 'dist/app.module.js'));
  const { HttpExceptionFilter } = require(
    path.join(root, 'dist/common/filters/http-exception.filter.js'),
  );
  const { OperationalLoggerService } = require(
    path.join(root, 'dist/common/logging/operational-logger.service.js'),
  );
  const { ErrorCode } = require(
    path.join(root, 'dist/common/errors/error-code.js'),
  );
  // Same AppModule, global guards, HTTP exception envelope and validation as main.
  // Test wrapper only adds explicit loopback binding; Swagger rendering is not a workload.
  const app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalFilters(
    new HttpExceptionFilter(app.get(OperationalLoggerService)),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Validation failed',
          fieldErrors: errors.map((e) => ({
            field: e.property,
            message: Object.values(e.constraints || {}).join(', '),
          })),
        }),
    }),
  );
  await app.listen(Number(process.env.PORT), '127.0.0.1');
  process.send({ ready: true });
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(0);
  }
  process.on('message', (m) => {
    if (m?.stop) void close();
  });
  process.on('disconnect', () => void close());
}
async function main(args) {
  const options = parseArgs(args),
    pgBin = preflight();
  if (options.preflight) {
    console.log(
      JSON.stringify({
        status: 'PREFLIGHT_OK',
        infrastructureCreated: false,
        dependenciesInstalled: false,
      }),
    );
    return;
  }
  const report = outputDirectory(),
    startedAt = new Date().toISOString();
  const preserved = {};
  for (const f of [
    '.env',
    'docs/Pull Reques',
    'src/app.module.ts',
    'src/auth/auth.module.ts',
    'src/auth/login-rate-limit.config.ts',
    'src/auth/sessions/access-session.service.ts',
    'package-lock.json',
  ])
    if (fs.existsSync(path.join(root, f)))
      preserved[f] = sha(path.join(root, f));
  const result = {
    startedAt,
    status: 'RUNNING',
    methodology: {
      model: 'closed-loop',
      transport: 'HTTP/1.1 keep-alive over loopback; no TLS/browser',
      readConcurrency: [1, 4, 8],
      warmupMsPerReadLevel: 1000,
      measurementMsPerReadLevel: 3000,
      requestCapPerPhase: 2000,
      requestTimeoutMs: 5000,
      loginLimit: 5,
      loginWindowMs: 60000,
      relaxedSecurity: false,
      loginSamples:
        'One discarded successful warm-up, four measured serial successes; after cooldown eight attempts at concurrency two (five expected successes, three 429).',
      percentiles:
        'Nearest rank, descriptive per single run; small login tail percentiles are not stable estimates.',
      responseTiming:
        'Request creation to complete response body; includes transport, guards, SQL, DTO/controller and serialization; not pure JWT crypto time.',
      logging:
        'Production structured logger remains enabled; stdout/stderr sink discarded, not retained. No external collector.',
      backend:
        'Compiled production AppModule with identical global filter/validation and guards, loopback-only test bootstrap; no Swagger rendering.',
    },
    warmup: { loginRequests: 1 },
    inputSha256: inputHashes(),
    workloads: {},
    privacy:
      'No credentials, tokens, response bodies, emails, IP addresses, raw SQL parameters or raw exception details saved.',
  };
  let temp,
    data,
    pg,
    api,
    owner,
    db,
    stop = false,
    verified = false,
    agent;
  const clients = new Set();
  const interruption = () => {
    stop = true;
    agent?.destroy();
    if (api && api.exitCode === null) api.kill();
  };
  process.once('SIGINT', interruption);
  process.once('SIGTERM', interruption);
  const timeout = setTimeout(interruption, 180000);
  timeout.unref();
  const check = () => invariant(!stop, 'RUN_INTERRUPTED_OR_TIMED_OUT');
  const pause = async (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      check();
      await new Promise((r) =>
        setTimeout(r, Math.min(250, end - performance.now())),
      );
    }
  };
  const exited = (p) => !p || p.exitCode !== null || p.signalCode !== null;
  async function connect(config, database) {
    const { Client } = require('pg'),
      c = new Client({
        ...config,
        database,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        statement_timeout: 5000,
      });
    clients.add(c);
    try {
      await c.connect();
      return c;
    } catch (e) {
      await c.end().catch(() => {});
      clients.delete(c);
      throw e;
    }
  }
  try {
    const pgPort = await freePort(),
      apiPort = await freePort(),
      password = crypto.randomBytes(32).toString('hex'),
      jwtSecret = crypto.randomBytes(48).toString('hex'),
      nonce = crypto.randomBytes(32).toString('hex'),
      database = 'qaryati_perf_' + crypto.randomBytes(8).toString('hex');
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-auth-perf-'));
    data = path.join(temp, 'data');
    fs.writeFileSync(
      path.join(temp, 'ownership.json'),
      JSON.stringify({ nonce, database }),
      { mode: 0o600, flag: 'wx' },
    );
    const pwfile = path.join(temp, 'initial-password');
    fs.writeFileSync(pwfile, password, { mode: 0o600, flag: 'wx' });
    try {
      const init = spawnSync(
        path.join(pgBin, 'initdb.exe'),
        [
          '-D',
          data,
          '-U',
          'qaryati_perf_owner',
          '--auth=scram-sha-256',
          '--pwfile=' + pwfile,
          '--encoding=UTF8',
          '--locale=C',
          '--no-instructions',
        ],
        { stdio: 'ignore', windowsHide: true, timeout: 60000 },
      );
      invariant(init.status === 0, 'OWNED_INITDB_FAILED');
    } finally {
      fs.unlinkSync(pwfile);
    }
    pg = spawn(
      path.join(pgBin, 'postgres.exe'),
      ['-D', data, '-h', '127.0.0.1', '-p', String(pgPort)],
      { stdio: 'ignore', windowsHide: true },
    );
    const config = {
      host: '127.0.0.1',
      port: pgPort,
      user: 'qaryati_perf_owner',
      password,
    };
    for (let i = 0; i < 80; i++) {
      check();
      invariant(!exited(pg), 'OWNED_POSTGRES_EXITED');
      try {
        owner = await connect(config, 'postgres');
        break;
      } catch {}
      await pause(200);
    }
    invariant(owner, 'OWNED_POSTGRES_NOT_READY');
    const {
      rows: [identity],
    } = await owner.query(
      "SELECT current_setting('data_directory') AS directory",
    );
    invariant(
      fs.realpathSync(identity.directory).toLowerCase() ===
        fs.realpathSync(data).toLowerCase(),
      'POSTGRES_IDENTITY_MISMATCH',
    );
    await owner.query('CREATE DATABASE ' + database);
    await owner.end();
    clients.delete(owner);
    owner = undefined;
    db = await connect(config, database);
    const {
      rows: [actual],
    } = await db.query(
      "SELECT current_database() AS name,current_setting('data_directory') AS directory",
    );
    invariant(
      actual.name === database &&
        fs.realpathSync(actual.directory).toLowerCase() ===
          fs.realpathSync(data).toLowerCase(),
      'DATABASE_IDENTITY_MISMATCH',
    );
    verified = true;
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
      NODE_ENV: 'production',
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
      BROWSER_AUTH_ENABLED: 'false',
      QARYATI_BENCHMARK_NONCE: nonce,
    });
    api = spawn(process.execPath, [__filename, '--owned-backend'], {
      cwd: temp,
      env,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('BACKEND_START_TIMEOUT')),
        30000,
      );
      api.once('message', (m) => {
        if (m?.ready) {
          clearTimeout(timer);
          resolve();
        }
      });
      api.once('exit', () => {
        clearTimeout(timer);
        reject(new Error('OWNED_BACKEND_EXITED'));
      });
      api.once('error', () => {
        clearTimeout(timer);
        reject(new Error('OWNED_BACKEND_START_FAILED'));
      });
    });
    agent = new http.Agent({
      keepAlive: true,
      maxSockets: 10,
      maxFreeSockets: 10,
    });
    async function request(method, route, token, body) {
      check();
      verifyLocalTarget(apiPort, route);
      const begun = performance.now(),
        encoded = body ? JSON.stringify(body) : undefined;
      return new Promise((resolve) => {
        let done = false;
        const finish = (value) => {
          if (!done) {
            done = true;
            resolve({ ...value, ms: performance.now() - begun });
          }
        };
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: apiPort,
            path: route,
            method,
            agent,
            headers: {
              ...(token ? { Authorization: 'Bearer ' + token } : {}),
              ...(encoded
                ? {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(encoded),
                  }
                : {}),
            },
          },
          (res) => {
            let text = '',
              bytes = 0;
            res.on('data', (b) => {
              bytes += b.length;
              if (bytes > 1024 * 1024) req.destroy();
              else text += b;
            });
            res.on('end', () => {
              let body;
              try {
                body = text ? JSON.parse(text) : null;
              } catch {}
              finish({
                status: res.statusCode,
                body,
                noStore: res.headers['cache-control'] === 'no-store',
                retryAfter: Number(res.headers['retry-after']),
              });
            });
            res.on('error', () => finish({ status: 0 }));
          },
        );
        req.setTimeout(5000, () => req.destroy());
        req.on('error', () => finish({ status: 0 }));
        if (encoded) req.write(encoded);
        req.end();
      });
    }
    async function phase(
      name,
      concurrency,
      durationMs,
      cap,
      send,
      expected = [200],
    ) {
      const samples = [],
        observations = [],
        begin = performance.now();
      let issued = 0,
        sampling;
      const sample = () => {
        if (sampling) return;
        sampling = (async () => {
          const { rows } = await db.query(
            'SELECT state,wait_event_type,wait_event,count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() GROUP BY state,wait_event_type,wait_event',
          );
          observations.push(rows);
        })().finally(() => {
          sampling = undefined;
        });
        sampling.catch(() => {});
      };
      const interval = setInterval(sample, 200);
      interval.unref();
      try {
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            while (performance.now() - begin < durationMs && issued < cap) {
              const index = issued++;
              const response = await send(index);
              samples.push({ status: response.status, ms: response.ms });
              invariant(response.status !== 0, 'HTTP_TRANSPORT_FAILURE');
              invariant(response.noStore, 'CACHE_POLICY_CHANGED');
            }
          }),
        );
      } finally {
        clearInterval(interval);
        if (sampling) await sampling;
      }
      invariant(samples.length > 0, 'EMPTY_MEASUREMENT_PHASE');
      const summary = summarize(
        samples,
        performance.now() - begin,
        concurrency,
        expected,
      );
      summary.databaseObservations = {
        sampleIntervalMs: 200,
        snapshots: observations.length,
        maxOtherConnections: Math.max(
          0,
          ...observations.map((rows) => rows.reduce((n, r) => n + r.count, 0)),
        ),
        maxActiveConnections: Math.max(
          0,
          ...observations.map((rows) =>
            rows
              .filter((r) => r.state === 'active')
              .reduce((n, r) => n + r.count, 0),
          ),
        ),
        lockWaitConnectionSnapshots: observations
          .flat()
          .filter((r) => r.wait_event_type === 'Lock')
          .reduce((n, r) => n + r.count, 0),
        note: 'Coarse sampled states, not per-request query tracing or proof that short waits never occurred. Sampler adds a small local DB workload.',
      };
      result.workloads[name] = summary;
      invariant(summary.unexpectedOutcomeRate === 0, 'UNEXPECTED_HTTP_OUTCOME');
      return summary;
    }
    const argon2 = require('argon2'),
      fixturePassword = crypto.randomBytes(24).toString('hex'),
      hash = await argon2.hash(fixturePassword, { type: argon2.argon2id });
    const {
      rows: [admin],
    } = await db.query(
      "INSERT INTO app_user(username,email,password_hash,role) VALUES($1,$2,$3,'ADMIN') RETURNING id::text AS id",
      ['perf_admin', 'perf_admin@example.test', hash],
    );
    await db.query(
      "INSERT INTO app_user(username,email,password_hash,role) SELECT 'perf_fixture_'||g,'perf_fixture_'||g||'@example.test',$1,'VIEWER' FROM generate_series(1,1000) g",
      [hash],
    );
    const credentials = {
      email: 'perf_admin@example.test',
      password: fixturePassword,
    };
    const warmLogin = await request(
      'POST',
      '/api/v1/auth/login',
      undefined,
      credentials,
    );
    invariant(warmLogin.status === 200, 'WARMUP_LOGIN_FAILED');
    const victim = warmLogin.body.access_token,
      tokens = [],
      serial = [],
      serialStart = performance.now();
    for (let i = 0; i < 4; i++) {
      const r = await request(
        'POST',
        '/api/v1/auth/login',
        undefined,
        credentials,
      );
      invariant(r.status === 200 && r.noStore, 'MEASURED_LOGIN_FAILED');
      serial.push({ status: r.status, ms: r.ms });
      tokens.push(r.body.access_token);
    }
    result.workloads.loginSerial = summarize(
      serial,
      performance.now() - serialStart,
      1,
      [200],
    );
    const mainToken = tokens[0],
      claims = JSON.parse(
        Buffer.from(mainToken.split('.')[1], 'base64url').toString(),
      );
    await phase(
      'rateLimitBurst',
      4,
      3000,
      12,
      () => request('POST', '/api/v1/auth/login', undefined, credentials),
      [429],
    );
    const rateWindowFinishedAt = performance.now();
    for (const concurrency of [1, 4, 8]) {
      await phase('warmupReadC' + concurrency, concurrency, 1000, 1000, () =>
        request('GET', '/api/v1/users/' + admin.id, mainToken),
      );
      result.warmup['readC' + concurrency] =
        result.workloads['warmupReadC' + concurrency];
      delete result.workloads['warmupReadC' + concurrency];
      await phase(
        'authenticatedReadC' + concurrency,
        concurrency,
        3000,
        2000,
        () => request('GET', '/api/v1/users/' + admin.id, mainToken),
      );
    }
    await phase('warmupPaginated', 4, 1000, 1000, () =>
      request('GET', '/api/v1/users/paginated?size=20', mainToken),
    );
    result.warmup.paginated = result.workloads.warmupPaginated;
    delete result.workloads.warmupPaginated;
    await phase('paginatedUsersC4', 4, 3000, 1500, () =>
      request('GET', '/api/v1/users/paginated?size=20', mainToken),
    );
    const sql = lookupSQL(),
      params = [claims.jti, admin.id, 'bearer', claims.exp];
    const simplify = (node) => ({
      nodeType: node['Node Type'],
      indexName: node['Index Name'],
      actualRows: node['Actual Rows'],
      actualLoops: node['Actual Loops'],
      sharedHitBlocks: node['Shared Hit Blocks'],
      sharedReadBlocks: node['Shared Read Blocks'],
      rowsRemovedByFilter: node['Rows Removed by Filter'],
      children: node.Plans?.map(simplify),
    });
    async function sqlProbe() {
      for (let i = 0; i < 20; i++) await db.query(sql, params);
      const samples = [];
      for (let i = 0; i < 100; i++) {
        const t = performance.now();
        const r = await db.query(sql, params);
        invariant(r.rowCount === 1, 'SESSION_LOOKUP_MISMATCH');
        samples.push(performance.now() - t);
      }
      const { rows } = await db.query(
        'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql,
        params,
      );
      const plan = rows[0]['QUERY PLAN'][0];
      return {
        clientRoundTripMs: quantiles(samples),
        planningMs: plan['Planning Time'],
        executionMs: plan['Execution Time'],
        plan: simplify(plan.Plan),
      };
    }
    const before = await sqlProbe();
    await db.query(
      "INSERT INTO auth_session(id,user_id,transport,created_at,expires_at) SELECT gen_random_uuid(),u.id,'bearer',clock_timestamp(),clock_timestamp()+interval '15 minutes' FROM app_user u CROSS JOIN generate_series(1,10) g WHERE u.username LIKE 'perf_fixture_%'",
    );
    await db.query('ANALYZE auth_session');
    const after = await sqlProbe();
    const {
      rows: [cardinality],
    } = await db.query('SELECT count(*)::int AS sessions FROM auth_session');
    result.database = {
      querySource:
        'src/auth/sessions/access-session.service.ts assertActive, exact extracted SQL',
      querySha256: crypto.createHash('sha256').update(sql).digest('hex'),
      warmupQueriesPerProbe: 20,
      measuredQueriesPerProbe: 100,
      rowsAfterSyntheticPopulation: cardinality.sessions,
      syntheticRowsAdded: 10000,
      beforePopulation: before,
      afterPopulation: after,
      note: 'Warm-cache primary-key lookup probes, no optimization applied; population comparison is not before/after optimization evidence. Plans exclude parameter values.',
    };
    let launched = 0,
      release;
    const dispatched = new Promise((r) => (release = r)),
      raceStart = performance.now(),
      raceSamples = [];
    const race = Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let i = 0; i < 20; i++) {
          launched++;
          if (launched === 4) release();
          const r = await request('GET', '/api/v1/users/' + admin.id, victim);
          raceSamples.push({ status: r.status, ms: r.ms });
        }
      }),
    );
    await dispatched;
    const revocation = await request('POST', '/api/v1/auth/logout', victim);
    invariant(
      revocation.status === 204 && revocation.noStore,
      'REVOCATION_FAILED',
    );
    await race;
    result.workloads.revocationInFlightReads = summarize(
      raceSamples,
      performance.now() - raceStart,
      4,
      [200, 401],
    );
    invariant(
      result.workloads.revocationInFlightReads.unexpectedOutcomeRate === 0,
      'REVOCATION_RACE_FAILED',
    );
    result.revocation = {
      acknowledgementMs: revocation.ms,
      note: 'Pre-ack requests can complete with 200. Post-ack phase starts only after 204 is fully received.',
    };
    await phase(
      'revocationPostAcknowledgement',
      4,
      3000,
      40,
      () => request('GET', '/api/v1/users/' + admin.id, victim),
      [401],
    );
    const {
      rows: [version],
    } = await db.query('SELECT version() AS version');
    const {
      rows: [settings],
    } = await db.query(
      "SELECT current_setting('max_connections') AS max_connections,current_setting('shared_buffers') AS shared_buffers,current_setting('fsync') AS fsync,current_setting('synchronous_commit') AS synchronous_commit",
    );
    result.environment = {
      temporaryPostgresSettings: settings,
      node: process.version,
      postgres: version.version,
      platform: process.platform,
      osRelease: os.release(),
      architecture: process.arch,
      cpuModel: os.cpus()[0]?.model,
      logicalCpuCount: os.availableParallelism(),
      totalMemoryBytes: os.totalmem(),
      backendInstances: 1,
      users: 1001,
      tls: false,
      browserAuthEnabled: false,
      queryStatisticsExtensionUsed: false,
    };
    console.log(
      'Bounded read/query/revocation phases complete; waiting for unchanged login budget.',
    );
    await pause(
      Math.max(0, 61000 - (performance.now() - rateWindowFinishedAt)),
    );
    const burstSamples = [],
      burstStart = performance.now();
    let next = 0;
    await Promise.all(
      Array.from({ length: 2 }, async () => {
        while (next++ < 8) {
          const r = await request(
            'POST',
            '/api/v1/auth/login',
            undefined,
            credentials,
          );
          burstSamples.push({ status: r.status, ms: r.ms });
          if (r.status === 429)
            invariant(
              r.retryAfter >= 1 && r.retryAfter <= 60,
              'INVALID_RETRY_AFTER',
            );
        }
      }),
    );
    result.workloads.loginConcurrent = summarize(
      burstSamples,
      performance.now() - burstStart,
      2,
      [200, 429],
    );
    invariant(
      result.workloads.loginConcurrent.statusDistribution[200] === 5 &&
        result.workloads.loginConcurrent.statusDistribution[429] === 3,
      'SHARED_RATE_LIMIT_CHANGED',
    );
    const all = await request('POST', '/api/v1/auth/logout-all', mainToken);
    invariant(all.status === 204, 'LOGOUT_ALL_FAILED');
    const final = await request('GET', '/api/v1/users/' + admin.id, tokens[1]);
    invariant(final.status === 401, 'LOGOUT_ALL_NOT_ENFORCED');
    result.logoutAll = {
      status: all.status,
      latencyMs: all.ms,
      independentSessionAfterStatus: final.status,
    };
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL';
    result.failureCode = /^[A-Z_]+$/.test(error.message)
      ? error.message
      : 'SANITIZED_EXECUTION_FAILURE';
  } finally {
    clearTimeout(timeout);
    agent?.destroy();
    for (const c of clients) await c.end().catch(() => {});
    if (api && !exited(api)) {
      if (api.connected) api.send({ stop: true });
      for (let i = 0; i < 30 && !exited(api); i++)
        await new Promise((r) => setTimeout(r, 100));
      if (!exited(api)) {
        api.kill();
        for (let i = 0; i < 20 && !exited(api); i++)
          await new Promise((r) => setTimeout(r, 100));
      }
    }
    const backendStopped = exited(api);
    let postgresStopped = exited(pg),
      removed = !temp;
    if (pg && !postgresStopped) {
      const pgStop = spawnSync(
        path.join(pgBin, 'pg_ctl.exe'),
        ['-D', data, '-m', 'fast', '-w', '-t', '15', 'stop'],
        { stdio: 'ignore', windowsHide: true, timeout: 20000 },
      );
      postgresStopped = pgStop.status === 0;
    }
    if (temp && backendStopped && postgresStopped) {
      const target = fs.realpathSync(temp);
      invariant(
        path.dirname(target).toLowerCase() ===
          fs.realpathSync(os.tmpdir()).toLowerCase() &&
          path.basename(target).startsWith('qaryati-auth-perf-') &&
          !fs.lstatSync(temp).isSymbolicLink(),
        'UNSAFE_CLEANUP_TARGET',
      );
      fs.rmSync(target, { recursive: true, force: true });
      removed = true;
    }
    const unchanged = Object.entries(preserved).every(
      ([f, h]) => sha(path.join(root, f)) === h,
    );
    result.completedAt = new Date().toISOString();
    result.implementationInputsUnchanged = Object.entries(
      result.inputSha256,
    ).every(([file, hash]) => sha(path.join(root, file)) === hash);
    if (!result.implementationInputsUnchanged) result.status = 'FAIL';
    result.isolation = {
      ownedClusterAndDatabaseVerified: verified,
      postgresBoundToLoopback: true,
      backendBoundToLoopback: true,
      externalTargetsAccepted: false,
      existingDatabaseAccessed: false,
    };
    result.cleanup = {
      backendStopped,
      postgresStopped,
      temporaryFilesRemoved: removed,
      preservedInputsUnchanged: unchanged,
    };
    if (!backendStopped || !postgresStopped || !removed || !unchanged)
      result.status = 'FAIL';
    fs.writeFileSync(
      path.join(report, 'results.json'),
      JSON.stringify(result, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'New report: ' + path.relative(root, path.join(report, 'results.json')),
    );
    console.log(
      JSON.stringify({
        status: result.status,
        failureCode: result.failureCode,
        cleanup: result.cleanup,
      }),
    );
    process.removeListener('SIGINT', interruption);
    process.removeListener('SIGTERM', interruption);
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = {
  parseArgs,
  quantiles,
  summarize,
  verifyLocalTarget,
  lookupSQL,
};
if (require.main === module) {
  if (process.argv[2] === '--owned-backend') {
    ownedBackend().catch(() => process.exit(1));
  } else
    main(process.argv.slice(2)).catch(() => {
      console.error(
        'Preflight/report setup rejected; no external database fallback.',
      );
      process.exitCode = 1;
    });
}
