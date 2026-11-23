const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  net = require('node:net'),
  crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { quantiles, lookupSQL } = require('./run-auth-performance.cjs');
const root = path.resolve(__dirname, '..');
const assert = (ok, code) => {
  if (!ok) throw new Error(code);
};
const hash = (f) =>
  crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const normalize = (sql) => sql.replace(/\s+/g, ' ').trim();
function args(values) {
  assert(
    values.every((x) =>
      ['--allow-test-writes', '--preflight-only'].includes(x),
    ) && new Set(values).size === values.length,
    'INVALID_ARGUMENTS',
  );
  assert(
    values.includes('--preflight-only') ||
      values.includes('--allow-test-writes'),
    'OPT_IN_REQUIRED',
  );
  return values.includes('--preflight-only');
}
function safePlan(node) {
  const names = [
    'Node Type',
    'Relation Name',
    'Index Name',
    'Actual Rows',
    'Actual Loops',
    'Actual Total Time',
    'Rows Removed by Filter',
    'Rows Removed by Index Recheck',
    'Shared Hit Blocks',
    'Shared Read Blocks',
    'Shared Dirtied Blocks',
    'Shared Written Blocks',
    'Temp Read Blocks',
    'Temp Written Blocks',
    'Sort Method',
    'Sort Space Used',
    'Sort Space Type',
    'Heap Fetches',
    'Plan Rows',
    'Total Cost',
  ];
  const out = {};
  for (const key of names) if (node[key] !== undefined) out[key] = node[key];
  if (node.Plans) out.Plans = node.Plans.map(safePlan);
  return out;
}
function publicStatement(query) {
  return {
    sql: normalize(query.sql),
    parameterTypes: query.params.map((value) =>
      value instanceof Date
        ? 'timestamp'
        : value === null
          ? 'null'
          : typeof value,
    ),
  };
}
function preflight() {
  assert(process.platform === 'win32', 'WINDOWS_ONLY');
  const bin =
    process.env.QARYATI_TEST_PG_BIN ||
    path.join(
      process.env.ProgramFiles || 'C:/Program Files',
      'PostgreSQL',
      '17',
      'bin',
    );
  assert(path.isAbsolute(bin), 'ABSOLUTE_BINARY_PATH_REQUIRED');
  for (const file of ['initdb.exe', 'postgres.exe', 'pg_ctl.exe'])
    assert(fs.existsSync(path.join(bin, file)), 'POSTGRES_TOOLS_REQUIRED');
  for (const file of [
    'users/users.service',
    'auth/sessions/access-session.service',
    'auth/access-token.service',
    'auth/auth.service',
    'audit/audit-reader.service',
    'database/migrations/1700000000002-CreateAccessSessions',
  ])
    assert(
      fs.existsSync(path.join(root, 'dist', file + '.js')),
      'CURRENT_BUILD_REQUIRED',
    );
  require.resolve('pg');
  require.resolve('typeorm');
  lookupSQL();
  return bin;
}
function fingerprints() {
  const result = {};
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else result[path.relative(root, f).replaceAll('\\', '/')] = hash(f);
    }
  }
  for (const dir of ['src', 'dist']) walk(path.join(root, dir));
  for (const file of [
    'package.json',
    'package-lock.json',
    'scripts/experiment-audit-request-index.cjs',
  ])
    result[file] = hash(path.join(root, file));
  return result;
}
async function port() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}
async function run(values) {
  const checkOnly = args(values),
    bin = preflight();
  if (checkOnly) {
    console.log(
      JSON.stringify({ status: 'PREFLIGHT_OK', infrastructureCreated: false }),
    );
    return;
  }
  const parent = path.join(root, '.tmp', 'validation');
  for (const dir of [path.dirname(parent), parent]) {
    fs.mkdirSync(dir, { recursive: true });
    assert(!fs.lstatSync(dir).isSymbolicLink(), 'UNSAFE_OUTPUT_PARENT');
  }
  assert(
    fs.realpathSync(parent) ===
      path.join(fs.realpathSync(root), '.tmp', 'validation'),
    'OUTPUT_ESCAPE',
  );
  const out = path.join(parent, 'audit-request-index-' + crypto.randomUUID());
  fs.mkdirSync(out, { mode: 0o700 });
  const baseline = fingerprints(),
    preserved = {};
  for (const f of ['.env', 'docs/Pull Reques'])
    if (fs.existsSync(path.join(root, f)))
      preserved[f] = hash(path.join(root, f));
  const report = {
    startedAt: new Date().toISOString(),
    status: 'RUNNING',
    methodology: {
      auditRows: 100000,
      users: 10000,
      readSamples: 50,
      insertSamples: 100,
      discardedWarmups: 10,
      phases: ['baseline', 'indexed', 'rollback-baseline', 'indexed-repeat'],
      purpose:
        'Temporary-only non-unique request_id B-tree experiment; original production migrations unchanged.',
      httpServerStarted: false,
    },
    harnessEnvironment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpuModel: os.cpus()[0]?.model,
      availableLogicalCpus: os.availableParallelism(),
      totalMemoryBytes: os.totalmem(),
    },
    datasets: [],
    inputSha256: baseline,
  };
  let clusterVerified = false,
    verifiedDatabases = 0;
  let pg,
    temp,
    data,
    owner,
    source,
    plain,
    interrupted = false;
  const check = () => assert(!interrupted, 'INTERRUPTED_OR_TIMEOUT');
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const stop = () => {
    interrupted = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const timer = setTimeout(stop, 180000);
  timer.unref();
  const { Client } = require('pg');
  const connect = async (config, database) => {
    const c = new Client({
      ...config,
      database,
      connectionTimeoutMillis: 2000,
      query_timeout: 10000,
    });
    try {
      await c.connect();
      return c;
    } catch (e) {
      await c.end().catch(() => {});
      throw e;
    }
  };
  try {
    const pgPort = await port(),
      password = crypto.randomBytes(32).toString('hex');
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-db-profile-'));
    data = path.join(temp, 'data');
    const passfile = path.join(temp, 'password');
    fs.writeFileSync(passfile, password, { mode: 0o600, flag: 'wx' });
    try {
      const init = spawnSync(
        path.join(bin, 'initdb.exe'),
        [
          '-D',
          data,
          '-U',
          'qaryati_profile_owner',
          '--auth=scram-sha-256',
          '--pwfile=' + passfile,
          '--encoding=UTF8',
          '--locale=C',
          '--no-instructions',
        ],
        { stdio: 'ignore', windowsHide: true, timeout: 60000 },
      );
      assert(init.status === 0, 'INITDB_FAILED');
    } finally {
      fs.unlinkSync(passfile);
    }
    pg = spawn(
      path.join(bin, 'postgres.exe'),
      ['-D', data, '-h', '127.0.0.1', '-p', String(pgPort)],
      { stdio: 'ignore', windowsHide: true },
    );
    const config = {
      host: '127.0.0.1',
      port: pgPort,
      user: 'qaryati_profile_owner',
      password,
    };
    for (let i = 0; i < 80; i++) {
      check();
      assert(pg.exitCode === null, 'POSTGRES_EXITED');
      try {
        owner = await connect(config, 'postgres');
        break;
      } catch {}
      await pause(200);
    }
    assert(owner, 'POSTGRES_NOT_READY');
    const {
      rows: [identity],
    } = await owner.query(
      "SELECT current_setting('data_directory') AS directory",
    );
    assert(
      fs.realpathSync(identity.directory).toLowerCase() ===
        fs.realpathSync(data).toLowerCase(),
      'CLUSTER_IDENTITY_MISMATCH',
    );
    clusterVerified = true;

    require('reflect-metadata');
    const { DataSource } = require('typeorm');
    const load = (f) => require(path.join(root, 'dist', f + '.js'));
    const { AppUser } = load('users/entities/app-user.entity');
    const { AuditLog } = load('audit/entities/audit-log.entity');
    const { AccessSession } = load(
      'auth/sessions/entities/access-session.entity',
    );
    const { AuditReaderService } = load('audit/audit-reader.service');
    const { AuditService } = load('audit/audit.service');
    const migrations = [
      load('database/migrations/1700000000000-CreateTables')
        .CreateTables1700000000000,
      load('database/migrations/1700000000001-SeedGovernorates')
        .SeedGovernorates1700000000001,
      load('database/migrations/1700000000002-CreateAccessSessions')
        .CreateAccessSessions1700000000002,
    ];
    const database =
      'qaryati_profile_10000_' + crypto.randomBytes(8).toString('hex');
    assert(
      /^qaryati_profile_10000_[a-f0-9]{16}$/.test(database),
      'UNSAFE_DATABASE_NAME',
    );
    await owner.query('CREATE DATABASE ' + database);
    let captured;
    const logger = {
      logQuery(sql, params) {
        if (captured) captured.push({ sql, params: params || [] });
      },
      logQueryError() {},
      logQuerySlow() {},
      logSchemaBuild() {},
      logMigration() {},
      log() {},
    };
    source = new DataSource({
      type: 'postgres',
      host: config.host,
      port: config.port,
      username: config.user,
      password,
      database,
      entities: [AppUser, AuditLog, AccessSession],
      migrations,
      logging: ['query'],
      logger,
      extra: { max: 2, statement_timeout: 10000 },
      synchronize: false,
      migrationsRun: false,
    });
    await source.initialize();
    const verify = async () => {
      const [v] = await source.query(
        "SELECT current_database() AS name,current_setting('data_directory') AS directory",
      );
      assert(
        v.name === database &&
          fs.realpathSync(v.directory).toLowerCase() ===
            fs.realpathSync(data).toLowerCase(),
        'DATABASE_IDENTITY_MISMATCH',
      );
    };
    await verify();
    verifiedDatabases++;
    await source.runMigrations();
    await source.query(
      "INSERT INTO app_user(id,username,email,password_hash,role,enabled,created_at) SELECT g,'profile_'||lpad(g::text,6,'0'),'profile_'||lpad(g::text,6,'0')||'@example.test','not-a-login-fixture','VIEWER',true,now()-interval '30 days'+g::double precision/10000*interval '30 days' FROM generate_series(1,10000) g",
    );
    await source.query(
      "INSERT INTO audit_log(user_id,entity_type,entity_id,action,old_value,new_value,request_id,created_at) SELECT ((g-1)%10000)+1,'AppUser',((g-1)%10000)+1,CASE WHEN g%10=0 THEN 'CREATE' ELSE 'UPDATE' END,NULL,'{\"enabled\":true}'::jsonb,CASE WHEN g>99900 THEN 'fixture-shared' ELSE 'fixture-'||lpad(g::text,8,'0') END,timestamptz '2026-10-01T00:00:00Z'+g::double precision/100000*interval '30 days' FROM generate_series(1,100000) g",
    );
    await source.query(
      'UPDATE audit_log SET id=9007199254740992 WHERE id=99999',
    );
    await source.query(
      'UPDATE audit_log SET id=9007199254740993 WHERE id=100000',
    );
    await source.query("SELECT setval('audit_log_id_seq',9007199254740993)");
    plain = await connect(config, database);
    const [environment] = await source.query(
      "SELECT version() AS version,current_setting('shared_buffers') AS shared_buffers,current_setting('work_mem') AS work_mem,current_setting('fsync') AS fsync,current_setting('synchronous_commit') AS synchronous_commit",
    );
    const dataset = {
      auditRows: 100000,
      users: 10000,
      environment,
      phases: [],
      fixture:
        '30-day synthetic Audit history; 99900 distinct request IDs and 100 records sharing one request ID; two adjacent exact BIGINT Audit IDs. User password fields are deliberately non-login placeholders; no HTTP server or login is used.',
    };
    report.datasets.push(dataset);
    const reader = new AuditReaderService(source.getRepository(AuditLog));
    const cases = [
      ['unique', { requestId: 'fixture-00050000' }],
      ['shared-page1', { requestId: 'fixture-shared' }],
      ['shared-page2', { requestId: 'fixture-shared', page: 2 }],
      ['absent', { requestId: 'fixture-absent' }],
      [
        'combined',
        { requestId: 'fixture-shared', action: 'UPDATE', actorUserId: '9902' },
      ],
    ];
    const operations = [];
    const canonical = [];
    const digest = (value) =>
      crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
    for (const [label, filter] of cases) {
      const query = { page: 1, size: 20, ...filter };
      captured = [];
      const value = await reader.findAll(query);
      const queries = captured;
      captured = undefined;
      assert(queries.length === 2, 'AUDIT_QUERY_SHAPE_CHANGED');
      canonical.push({ label, query, value });
      for (let i = 0; i < queries.length; i++)
        operations.push({
          label: label + (i === 0 ? '-count' : '-select'),
          ...queries[i],
        });
    }
    assert(canonical[0].value.totalElements === 1, 'UNIQUE_FILTER_FAILED');
    assert(
      canonical[1].value.totalElements === 100 &&
        canonical[1].value.totalPages === 5,
      'SHARED_FILTER_FAILED',
    );
    assert(canonical[2].value.content.length === 20, 'PAGINATION_FAILED');
    assert(
      canonical[3].value.totalElements === 0 &&
        canonical[3].value.content.length === 0,
      'EMPTY_FILTER_FAILED',
    );
    assert(canonical[4].value.totalElements === 1, 'COMBINED_FILTER_FAILED');
    assert(
      canonical[1].value.content[0].id === '9007199254740993' &&
        canonical[1].value.content[1].id === '9007199254740992',
      'BIGINT_PRECISION_FAILED',
    );
    assert(
      !canonical[1].value.content.some((x) =>
        canonical[2].value.content.some((y) => y.id === x.id),
      ),
      'PAGES_OVERLAP',
    );
    const qr = source.createQueryRunner();
    await qr.connect();
    await qr.startTransaction('READ COMMITTED');
    try {
      captured = [];
      await new AuditService().record(qr.manager, {
        userId: '1',
        entityType: 'AppUser',
        entityId: '2',
        action: 'UPDATE',
        oldValue: { enabled: true },
        newValue: { enabled: false },
        requestId: 'fixture-insert-probe',
      });
      const insert = captured.find((x) =>
        /^INSERT INTO "audit_log"/.test(x.sql),
      );
      assert(insert, 'AUDIT_INSERT_NOT_CAPTURED');
      operations.push({ label: 'audit-insert', ...insert });
      captured = undefined;
    } finally {
      captured = undefined;
      await qr.rollbackTransaction();
      await qr.release();
    }
    dataset.statements = operations.map((x) => ({
      label: x.label,
      ...publicStatement(x),
    }));
    dataset.resultDigests = canonical.map((x) => ({
      label: x.label,
      digest: digest(x.value),
      totalElements: x.value.totalElements,
      returned: x.value.content.length,
    }));
    const candidate = 'idx_audit_request_id_experiment';
    const correct = async () => {
      for (const c of canonical)
        assert(
          digest(await reader.findAll(c.query)) === digest(c.value),
          'RESULT_CHANGED',
        );
      const [{ count }] = await source.query(
        'SELECT count(*)::text AS count FROM audit_log',
      );
      assert(count === '100000', 'AUDIT_ROWS_CHANGED');
      return {
        casesCompared: canonical.length,
        identicalResults: true,
        paginationAndBigint: true,
        auditRows: count,
      };
    };
    for (const phase of [
      'baseline',
      'indexed',
      'rollback-baseline',
      'indexed-repeat',
    ]) {
      check();
      await verify();
      const adding = phase === 'indexed' || phase === 'indexed-repeat';
      let ddlMs = null;
      if (adding) {
        const t = performance.now();
        await source.query(
          'CREATE INDEX ' + candidate + ' ON audit_log(request_id)',
        );
        ddlMs = performance.now() - t;
      }
      if (phase === 'rollback-baseline')
        await source.query('DROP INDEX ' + candidate);
      // Same maintenance policy in every phase; no cold-cache or WAL-throughput claim.
      await source.query('VACUUM (ANALYZE) audit_log');
      const [sizes] = await source.query(
        "SELECT pg_relation_size('audit_log')::text AS heapBytes,pg_indexes_size('audit_log')::text AS allIndexBytes,pg_total_relation_size('audit_log')::text AS totalBytes",
      );
      const [idx] = await source.query(
        'SELECT coalesce(pg_relation_size(to_regclass($1)),0)::text AS candidateBytes',
        [candidate],
      );
      const indexList = await source.query(
        "SELECT indexname,indexdef FROM pg_indexes WHERE tablename='audit_log' ORDER BY indexname",
      );
      assert(
        indexList.some((x) => x.indexname === candidate) === adding,
        'INDEX_PHASE_MISMATCH',
      );
      const p = {
        phase,
        indexPresent: adding,
        indexCreationWallMs: ddlMs,
        storage: { ...sizes, ...idx },
        indexes: indexList,
        correctness: await correct(),
        queries: [],
      };
      for (const op of operations) {
        const measured = op.label === 'audit-insert' ? 100 : 50,
          samples = [];
        for (let i = 0; i < measured + 10; i++) {
          check();
          await plain.query('BEGIN ISOLATION LEVEL READ COMMITTED');
          try {
            await plain.query("SET LOCAL statement_timeout='10s'");
            await plain.query("SET LOCAL lock_timeout='5s'");
            const x = await plain.query(
              'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + op.sql,
              op.params,
            );
            const raw = x.rows[0]['QUERY PLAN'][0];
            if (i >= 10)
              samples.push({
                executionMs: raw['Execution Time'],
                planningMs: raw['Planning Time'],
                plan: safePlan(raw.Plan),
              });
          } finally {
            await plain.query('ROLLBACK');
          }
        }
        p.queries.push({
          label: op.label,
          executionMs: quantiles(samples.map((x) => x.executionMs)),
          planningMs: quantiles(samples.map((x) => x.planningMs)),
          samples,
        });
      }
      p.afterInsertCorrectness = await correct();
      dataset.phases.push(p);
      console.log('Completed temporary-only index experiment: ' + phase);
    }
    await verify();
    await source.query('DROP INDEX ' + candidate);
    dataset.finalIndexRemoved = true;
    dataset.finalCorrectness = await correct();
    await source.destroy();
    source = undefined;
    await plain.end();
    plain = undefined;
    report.status = 'PASS';
  } catch (e) {
    report.status = 'FAIL';
    report.failureCode = /^[A-Z_]+$/.test(e.message)
      ? e.message
      : 'SANITIZED_PROFILE_FAILURE';
  } finally {
    clearTimeout(timer);
    if (source?.isInitialized) await source.destroy().catch(() => {});
    if (plain) await plain.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    let stopped = !pg || pg.exitCode !== null || pg.signalCode !== null;
    if (!stopped) {
      const result = spawnSync(
        path.join(bin, 'pg_ctl.exe'),
        ['-D', data, '-m', 'fast', '-w', '-t', '15', 'stop'],
        { stdio: 'ignore', windowsHide: true, timeout: 20000 },
      );
      stopped = result.status === 0;
    }
    let removed = !temp;
    if (temp && stopped) {
      const target = fs.realpathSync(temp);
      assert(
        path.dirname(target).toLowerCase() ===
          fs.realpathSync(os.tmpdir()).toLowerCase() &&
          path.basename(target).startsWith('qaryati-db-profile-') &&
          !fs.lstatSync(temp).isSymbolicLink(),
        'UNSAFE_CLEANUP_PATH',
      );
      fs.rmSync(target, { recursive: true, force: true });
      removed = true;
    }
    report.completedAt = new Date().toISOString();
    report.inputsUnchanged = Object.entries(baseline).every(
      ([f, h]) => hash(path.join(root, f)) === h,
    );
    report.cleanup = {
      postgresStopped: stopped,
      temporaryFilesRemoved: removed,
      privateFilesUnchanged: Object.entries(preserved).every(
        ([f, h]) => hash(path.join(root, f)) === h,
      ),
    };
    report.isolation = {
      ownedDataDirectoryAndDatabaseVerified:
        clusterVerified &&
        verifiedDatabases === report.datasets.length &&
        verifiedDatabases > 0,
      clusterIdentityVerified: clusterVerified,
      databaseIdentityChecks: verifiedDatabases,
      existingQaryatiOrSharedDatabaseAccessed: false,
      noProductionSchemaOrIndexChange: true,
    };
    if (
      !stopped ||
      !removed ||
      !report.inputsUnchanged ||
      !report.cleanup.privateFilesUnchanged
    )
      report.status = 'FAIL';
    fs.writeFileSync(
      path.join(out, 'results.json'),
      JSON.stringify(report, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'New report: ' + path.relative(root, path.join(out, 'results.json')),
    );
    console.log(
      JSON.stringify({
        status: report.status,
        failureCode: report.failureCode,
        cleanup: report.cleanup,
      }),
    );
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    if (report.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { args, safePlan, publicStatement, normalize };
if (require.main === module)
  run(process.argv.slice(2)).catch(() => {
    console.error(
      'Profiling preflight/output rejected; no external target fallback.',
    );
    process.exitCode = 1;
  });
