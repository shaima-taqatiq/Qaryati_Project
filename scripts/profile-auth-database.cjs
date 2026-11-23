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
    'scripts/profile-auth-database.cjs',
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
  const out = path.join(parent, 'auth-db-profile-' + crypto.randomUUID());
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
      scales: [
        { users: 1000, sessions: 10000, auditRows: 10000 },
        { users: 10000, sessions: 100000, auditRows: 100000 },
      ],
      extraHotUserSessions: 1000,
      measuredExplainSamples: 10,
      discardedExplainWarmups: 2,
      profilePoolMaximum: 4,
      sqlStatementTimeoutMs: 10000,
      lockTimeoutMs: 5000,
      sessionRoundTripSamples: 100,
      source:
        'Captured actual compiled service calls through a non-printing test TypeORM logger; no reconstructed production query.',
      noCandidateIndexesCreated: true,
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
    const { DataSource } = require('typeorm'),
      { JwtService } = require('@nestjs/jwt'),
      argon2 = require('argon2');
    const load = (file) => require(path.join(root, 'dist', file + '.js'));
    const { AppUser } = load('users/entities/app-user.entity'),
      { AuditLog, AuditAction } = load('audit/entities/audit-log.entity'),
      { AccessSession } = load('auth/sessions/entities/access-session.entity');
    const { UsersService, LAST_ACTIVE_ADMIN_LOCK_KEY } = load(
        'users/users.service',
      ),
      { AccessSessionService } = load('auth/sessions/access-session.service'),
      { AccessTokenService, ACCESS_TOKEN_LIFETIME_SECONDS } = load(
        'auth/access-token.service',
      ),
      { AuthService } = load('auth/auth.service'),
      { AuditService } = load('audit/audit.service'),
      { AuditReaderService } = load('audit/audit-reader.service'),
      { ListUsersQueryDto } = load('users/dto/list-users-query.dto'),
      { AuditQueryDto } = load('audit/dto/audit-query.dto');
    const { requestContext } = load('common/context/request-context');
    const migrations = [
      load('database/migrations/1700000000000-CreateTables')
        .CreateTables1700000000000,
      load('database/migrations/1700000000001-SeedGovernorates')
        .SeedGovernorates1700000000001,
      load('database/migrations/1700000000002-CreateAccessSessions')
        .CreateAccessSessions1700000000002,
    ];
    const fixturePassword = crypto.randomBytes(24).toString('hex'),
      passwordHash = await argon2.hash(fixturePassword, {
        type: argon2.argon2id,
      });
    for (const users of [1000, 10000]) {
      check();
      const database =
        'qaryati_profile_' +
        users +
        '_' +
        crypto.randomBytes(8).toString('hex');
      assert(
        /^qaryati_profile_(1000|10000)_[a-f0-9]{16}$/.test(database),
        'UNSAFE_DATABASE_NAME',
      );
      await owner.query('CREATE DATABASE ' + database);
      let activeCapture;
      const logger = {
        logQuery(sql, params) {
          if (activeCapture) activeCapture.push({ sql, params: params || [] });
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
        extra: { max: 4, statement_timeout: 10000 },
        synchronize: false,
        migrationsRun: false,
      });
      await source.initialize();
      const [verified] = await source.query(
        "SELECT current_database() AS name,current_setting('data_directory') AS directory",
      );
      assert(
        verified.name === database &&
          fs.realpathSync(verified.directory).toLowerCase() ===
            fs.realpathSync(data).toLowerCase(),
        'DATABASE_IDENTITY_MISMATCH',
      );
      verifiedDatabases++;
      await source.runMigrations();
      plain = await connect(config, database);
      await source.query(
        "INSERT INTO app_user(id,username,email,password_hash,role,enabled,created_at) SELECT g,'profile_'||lpad(g::text,6,'0'),'profile_'||lpad(g::text,6,'0')||'@example.test',$1,CASE WHEN g IN (1,3,5) THEN 'ADMIN' WHEN g%10=0 THEN 'EDITOR' WHEN g%10=1 THEN 'VERIFIER' ELSE 'VIEWER' END,CASE WHEN g IN (1,2,3,4,5) THEN true ELSE g%10<>9 END,now()-interval '30 days'+g::double precision/$2*interval '30 days' FROM generate_series(1,$2::int) g",
        [passwordHash, users],
      );
      await source.query("SELECT setval('app_user_id_seq',$1)", [users]);
      await source.query(
        "WITH fixture AS (SELECT g,((g-1)/$1)%10 AS band,to_timestamp(floor(extract(epoch FROM now()))+CASE WHEN ((g-1)/$1)%10<2 THEN 300+g%600 ELSE -86400+g%600 END) AS expiry FROM generate_series(1,$2::int) g) INSERT INTO auth_session(id,user_id,transport,created_at,expires_at,revoked_at) SELECT gen_random_uuid(),((g-1)%$1)+1,CASE WHEN band%2=0 THEN 'bearer' ELSE 'browser' END,expiry-interval '900 seconds',expiry,CASE WHEN band>=4 THEN expiry-interval '840 seconds' ELSE NULL END FROM fixture",
        [users, users * 10],
      );
      await source.query(
        "WITH fixture AS (SELECT g,to_timestamp(floor(extract(epoch FROM now()))+CASE WHEN g<=20 THEN 300+g%600 ELSE -86400+g%600 END) AS expiry FROM generate_series(1,1000) g) INSERT INTO auth_session(id,user_id,transport,created_at,expires_at,revoked_at) SELECT gen_random_uuid(),2,'bearer',expiry-interval '900 seconds',expiry,CASE WHEN g<=20 THEN NULL ELSE expiry-interval '840 seconds' END FROM fixture",
      );
      await source.query(
        "INSERT INTO audit_log(user_id,entity_type,entity_id,action,old_value,new_value,request_id,created_at) SELECT ((g-1)%$1)+1,'AppUser',((g-1)%$1)+1,CASE WHEN g%10=0 THEN 'CREATE' ELSE 'UPDATE' END,NULL,'{\"enabled\":true}'::jsonb,'fixture-'||lpad(g::text,8,'0'),now()-interval '30 days'+g::double precision/$2*interval '30 days' FROM generate_series(1,$2::int) g",
        [users, users * 10],
      );
      const [fixtureChecks] = await source.query(
        "SELECT count(*) FILTER(WHERE expires_at-created_at <> interval '900 seconds')::int AS invalid_lifetime,count(*) FILTER(WHERE extract(epoch FROM expires_at)<>floor(extract(epoch FROM expires_at)))::int AS fractional_expiry FROM auth_session",
      );
      assert(
        fixtureChecks.invalid_lifetime === 0 &&
          fixtureChecks.fractional_expiry === 0,
        'SESSION_FIXTURE_POLICY_MISMATCH',
      );
      await source.query('ANALYZE app_user,auth_session,audit_log');
      const audit = new AuditService(),
        sessions = new AccessSessionService(source),
        service = new UsersService(
          source.getRepository(AppUser),
          source,
          audit,
          sessions,
        ),
        reader = new AuditReaderService(source.getRepository(AuditLog));
      const jwt = new JwtService({
          secret: crypto.randomBytes(48).toString('hex'),
          signOptions: {
            algorithm: 'HS256',
            expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
          },
          verifyOptions: { algorithms: ['HS256'] },
        }),
        tokens = new AccessTokenService(jwt),
        auth = new AuthService(service, tokens, sessions);
      const baseLogin = await auth.login(
          'profile_000001@example.test',
          fixturePassword,
        ),
        baseClaims = await tokens.verify(baseLogin.access_token);
      const logoutTarget = await sessions.create('1', 'bearer', async () => ({
        token: 'synthetic-unused',
        expiresAt: Math.floor(Date.now() / 1000) + 900,
      }));
      const [environment] = await source.query(
        "SELECT version() AS version,current_setting('shared_buffers') AS shared_buffers,current_setting('work_mem') AS work_mem,current_setting('fsync') AS fsync,current_setting('synchronous_commit') AS synchronous_commit",
      );
      const indexes = await source.query(
        "SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename=ANY($1::text[]) ORDER BY tablename,indexname",
        [['app_user', 'auth_session', 'audit_log']],
      );
      const dataset = {
        users,
        initialSessions: users * 10 + 1000 + 2,
        sessionFixturePolicyChecks: fixtureChecks,
        auditRows: users * 10,
        environment,
        indexes,
        operations: [],
        plans: [],
        assumptions:
          'Synthetic 30-day user/Audit timestamps; 3 ADMINs, ~10% disabled accounts, other roles mixed; baseline sessions per user: 2 active, 2 expired-unrevoked, 6 expired-revoked. Hot user has 1000 additional historical sessions, 20 unrevoked. Initial login/base session rows excluded from source fixture counts.',
      };
      const statementCache = new Map();
      async function profile(label, operation, reset) {
        check();
        const statements = [];
        activeCapture = statements;
        let value;
        const began = performance.now();
        try {
          value = await requestContext.run(
            { requestId: 'capture-' + users + '-' + label },
            operation,
          );
        } finally {
          activeCapture = undefined;
        }
        const captureWallMs = performance.now() - began;
        if (reset) await reset(value);
        const op = {
          name: label,
          captureWallMs,
          captureSamples: 1,
          totalSqlStatements: statements.length,
          dataStatements: statements.filter((q) =>
            /^(SELECT|INSERT|UPDATE|DELETE)/i.test(q.sql),
          ).length,
          querySequence: statements.map(publicStatement),
          planIds: [],
        };
        for (const [index, q] of statements.entries()) {
          if (
            !/^(SELECT|INSERT|UPDATE|DELETE)/i.test(q.sql) ||
            q.sql.includes('pg_advisory_xact_lock')
          )
            continue;
          const key = normalize(q.sql) + '|' + JSON.stringify(q.params);
          if (statementCache.has(key)) {
            op.planIds.push(statementCache.get(key));
            continue;
          }
          const runner = source.createQueryRunner();
          await runner.connect();
          const samples = [];
          let representative;
          try {
            for (let repeat = 0; repeat < 12; repeat++) {
              check();
              await runner.startTransaction('READ COMMITTED');
              try {
                await runner.query("SET LOCAL statement_timeout='10s'");
                await runner.query("SET LOCAL lock_timeout='5s'");
                const planStart = performance.now();
                const rows = await runner.query(
                  'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + q.sql,
                  q.params,
                );
                const roundTripMs = performance.now() - planStart;
                const plan = rows[0]['QUERY PLAN'][0];
                if (repeat >= 2) {
                  samples.push({
                    executionMs: plan['Execution Time'],
                    planningMs: plan['Planning Time'],
                    roundTripMs,
                  });
                  representative = plan;
                }
              } finally {
                await runner.rollbackTransaction();
              }
            }
          } finally {
            await runner.release();
          }
          const id = dataset.plans.length;
          statementCache.set(key, id);
          op.planIds.push(id);
          dataset.plans.push({
            id,
            firstOperation: label,
            statementPosition: index,
            ...publicStatement(q),
            samples: samples.length,
            executionMs: quantiles(samples.map((s) => s.executionMs)),
            planningMs: quantiles(samples.map((s) => s.planningMs)),
            explainRoundTripMs: quantiles(samples.map((s) => s.roundTripMs)),
            representativePlan: safePlan(representative.Plan),
            triggers: (representative.Triggers || []).map((t) => ({
              name: t['Trigger Name'],
              calls: t.Calls,
              timeMs: t.Time,
            })),
            note: 'Two warm-up plus ten measured EXPLAINs. Every statement runs inside a rollback transaction; SQL values omitted. Sequence advancement, WAL and MVCC side effects are not undone.',
          });
        }
        dataset.operations.push(op);
        return value;
      }
      const page = (values) =>
          service.findPaginated(Object.assign(new ListUsersQueryDto(), values)),
        auditPage = (values) =>
          reader.findAll(Object.assign(new AuditQueryDto(), values));
      await profile('emailPresent', () =>
        service.findByEmailWithPassword('profile_000001@example.test'),
      );
      await profile('emailAbsent', () =>
        service.findByEmailWithPassword('absent@example.test'),
      );
      await profile('currentUserAndRbac', () => service.findById('1'));
      await profile('sessionValidation', () =>
        sessions.assertActive(baseClaims.jti, '1', 'bearer', baseClaims.exp),
      );
      const capturedSession = dataset.operations.find(
        (o) => o.name === 'sessionValidation',
      ).querySequence[0].sql;
      assert(
        capturedSession === normalize(lookupSQL()),
        'SESSION_SQL_DIFFERS_FROM_BENCHMARK',
      );
      const timings = [];
      for (let i = 0; i < 120; i++) {
        const t = performance.now();
        const r = await plain.query(lookupSQL(), [
          baseClaims.jti,
          '1',
          'bearer',
          baseClaims.exp,
        ]);
        assert(r.rowCount === 1, 'SESSION_PROBE_FAILED');
        if (i >= 20) timings.push(performance.now() - t);
      }
      dataset.plainSessionRoundTripMs = quantiles(timings);
      await profile('legacyUsersList', () => service.findAll());
      await profile('usersPageDefault', () => page({}));
      await profile('usersPageIdSort', () => page({ sort: 'id,desc' }));
      await profile('usersPageRoleEnabled', () =>
        page({ role: 'EDITOR', enabled: true }),
      );
      await profile('usersPageContainsRare', () => page({ q: '000321' }));
      await profile('usersPageContainsAbsent', () =>
        page({ q: 'no_match_token' }),
      );
      await profile('usersDeepOffset', () =>
        page({ page: Math.floor(users / 20), size: 20 }),
      );
      await profile('auditPageDefault', () => auditPage({}));
      await profile('auditByActor', () => auditPage({ actorUserId: '2' }));
      await profile('auditByRequestId', () =>
        auditPage({
          requestId:
            'fixture-' + String(Math.floor(users * 5)).padStart(8, '0'),
        }),
      );
      await profile('auditByEntity', () =>
        auditPage({ entityType: 'AppUser', entityId: '2' }),
      );
      await profile('auditLastDay', () =>
        auditPage({ from: new Date(Date.now() - 86400000).toISOString() }),
      );
      const saveState = async (userId) =>
        await source.query(
          'SELECT id::text,revoked_at FROM auth_session WHERE user_id=$1',
          [userId],
        );
      const restore = async (rows) =>
        source.query(
          'UPDATE auth_session s SET revoked_at=b.revoked_at FROM jsonb_to_recordset($1::jsonb) AS b(id uuid,revoked_at timestamptz) WHERE s.id=b.id',
          [JSON.stringify(rows)],
        );
      // Capture actual mutators, then restore logical fixture state before rollback-only EXPLAIN replay.
      await profile(
        'fullLoginSql',
        () => auth.login('profile_000001@example.test', fixturePassword),
        async (result) => {
          const claims = await tokens.verify(result.access_token);
          await source.query('DELETE FROM auth_session WHERE id=$1', [
            claims.jti,
          ]);
        },
      );
      await profile(
        'sessionCreation',
        () =>
          sessions.create('1', 'bearer', async () => ({
            token: 'synthetic-unused',
            expiresAt: Math.floor(Date.now() / 1000) + 900,
          })),
        async (row) => {
          await source.query('DELETE FROM auth_session WHERE id=$1', [
            row.sessionId,
          ]);
        },
      );
      await profile(
        'revokeCurrent',
        () => sessions.revokeCurrent(logoutTarget.sessionId, '1', 'bearer'),
        async () => {
          await source.query(
            'UPDATE auth_session SET revoked_at=NULL WHERE id=$1',
            [logoutTarget.sessionId],
          );
        },
      );
      let saved = await saveState('1');
      await profile(
        'logoutAllNormal',
        () => sessions.revokeAll('1'),
        async () => restore(saved),
      );
      saved = await saveState('2');
      await profile(
        'logoutAllHotHistory',
        () => sessions.revokeAll('2'),
        async () => restore(saved),
      );
      const clearCaptureAudit = (label) =>
        source.query('DELETE FROM audit_log WHERE request_id=$1', [
          'capture-' + users + '-' + label,
        ]);
      await profile(
        'roleUpdateOrdinary',
        () => service.updateRole('2', 'EDITOR', '1'),
        async () => {
          await source.query("UPDATE app_user SET role='VIEWER' WHERE id=2");
          await clearCaptureAudit('roleUpdateOrdinary');
        },
      );
      await profile(
        'roleUpdateAdmin',
        () => service.updateRole('3', 'EDITOR', '1'),
        async () => {
          await source.query("UPDATE app_user SET role='ADMIN' WHERE id=3");
          await clearCaptureAudit('roleUpdateAdmin');
        },
      );
      saved = await saveState('2');
      await profile(
        'disableUser',
        () => service.updateStatus('2', false, '1'),
        async () => {
          await source.query('UPDATE app_user SET enabled=true WHERE id=2');
          await restore(saved);
          await clearCaptureAudit('disableUser');
        },
      );
      await profile(
        'auditRecord',
        () =>
          source.transaction((manager) =>
            audit.record(manager, {
              userId: '1',
              entityType: 'AppUser',
              entityId: '2',
              action: AuditAction.UPDATE,
              oldValue: { enabled: true },
              newValue: { enabled: false },
              requestId: 'profile-audit',
            }),
          ),
        async () => {
          await source.query(
            "DELETE FROM audit_log WHERE request_id='profile-audit'",
          );
        },
      );
      // Observe real advisory-lock serialization across different targets, not simulated sleeps.
      const gate = source.createQueryRunner();
      await gate.connect();
      await gate.startTransaction('READ COMMITTED');
      let pending;
      const transactions = [];
      const waiters = async (pid, count) => {
        const deadline = performance.now() + 5000;
        while (performance.now() < deadline) {
          check();
          const rows = await source.query(
            'WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting p ON p.pid=ANY(pg_blocking_pids(a.pid))) SELECT DISTINCT a.wait_event_type,a.wait_event,a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=a.pid',
            [pid],
          );
          if (rows.length >= count) return rows;
        }
        throw new Error('WAITERS_NOT_OBSERVED');
      };
      try {
        const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
        await gate.query('SELECT id FROM app_user WHERE id=2 FOR UPDATE');
        const began = performance.now();
        const first = service.updateRole('2', 'EDITOR', '1');
        transactions.push(first);
        first.catch(() => {});
        await waiters(pid, 1);
        const second = service.updateRole('4', 'EDITOR', '1');
        transactions.push(second);
        second.catch(() => {});
        pending = Promise.all([first, second]);
        const observed = await waiters(pid, 2);
        const gatedMs = performance.now() - began;
        await gate.commitTransaction();
        await pending;
        dataset.contention = {
          independentWaitingTransactions: observed.length,
          waitTypes: observed.map((r) => ({
            type: r.wait_event_type,
            event: r.wait_event,
          })),
          controlledGateObservedMs: gatedMs,
          totalScenarioMs: performance.now() - began,
          successfulTransactions: 2,
          note: 'A test-held target-row lock makes the first real role change hold the global advisory lock; a different-target change waits behind it. Gate released immediately after observation, with no arbitrary delay. This proves serialization, not production contention frequency or typical wait time.',
        };
      } finally {
        if (gate.isTransactionActive) await gate.rollbackTransaction();
        await Promise.allSettled(transactions);
        await gate.release();
      }
      report.datasets.push(dataset);
      await source.destroy();
      source = undefined;
      await plain.end();
      plain = undefined;
      console.log('Completed isolated SQL profile: ' + users + ' users.');
    }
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
