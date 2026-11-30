// Preview: node test/live/village-postman.cjs
// Isolated execution: node test/live/village-postman.cjs --isolated
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const argon2 = require('argon2');

const root = path.resolve(__dirname, '../..');
const tools = path.join(root, 'node_modules/village-postman-tools/node_modules');
const bin = path.join(tools, '@embedded-postgres/windows-x64/native/bin');
const collectionPath = path.join(root, 'postman/Qaryati_Villages.postman_collection.json');
const reportPath = path.join(root, 'docs/village-postman-results.json');
const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));
const requests = collection.item;
const secret = () => randomBytes(36).toString('hex');

async function getPort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

function makeEnvironment(values = {}) {
  return {
    name: 'Qaryati Villages - isolated disposable',
    values: Object.entries(values).map(([key, value]) => ({
      key, value: String(value), enabled: true
    }))
  };
}

function runNewman(env) {
  const newman = require(path.join(tools, 'newman'));
  return new Promise((resolve, reject) => {
    newman.run({
      collection,
      environment: env,
      reporters: [],
      iterationCount: 1,
      ignoreRedirects: true,
      timeout: 180000,
      timeoutRequest: 10000,
      timeoutScript: 5000
    }, (err, summary) => err ? reject(err) : resolve(summary.run));
  });
}

async function main() {
  assert.equal(requests.length, 22, 'Expected 22 Village requests.');

  if (!process.argv.includes('--isolated')) {
    console.log('Preview only:', requests.length, 'requests planned.');
    console.log('No HTTP or database activity was performed.');
    return;
  }

  const runId = randomBytes(8).toString('hex');
  const database = 'village_postman_' + runId;
  const tmp = fs.mkdtempSync(path.join(root, '.village-postman-'));
  const data = path.join(tmp, 'data');
  const pg = (tool, args) => execFileSync(path.join(bin, tool + '.exe'), args, {
    stdio: 'ignore', windowsHide: true, timeout: 90000
  });

  const evidence = {
    startedAt: new Date().toISOString(),
    database,
    isolation: 'fresh private loopback PostgreSQL cluster',
    collectionSha256: createHash('sha256').update(fs.readFileSync(collectionPath)).digest('hex'),
    newmanVersion: require(path.join(tools, 'newman/package.json')).version,
    planned: requests.length,
    requests: [],
    failures: [],
    cleanup: {},
    passed: false
  };

  let app, admin, db, dbOwned = false;
  let stage = 'safety guard';

  try {
    const dry = await runNewman(makeEnvironment());
    assert.equal(dry.stats.requests.total, 0, 'Safety guard did not block the preview run.');
    assert.equal(dry.failures.length, 0);
    evidence.dryRunRequests = 0;

    stage = 'initialize isolated PostgreSQL';
    const config = {
      host: '127.0.0.1',
      port: await getPort(),
      user: 'village_fixture',
      password: secret(),
      connectionTimeoutMillis: 5000
    };
    const pwfile = path.join(tmp, 'init-password');
    fs.writeFileSync(pwfile, config.password, { mode: 0o600, flag: 'wx' });
    pg('initdb', [
      '-D', data, '-U', config.user, '--auth=scram-sha-256',
      '--encoding=UTF8', '--locale=C', '--pwfile=' + pwfile
    ]);
    fs.unlinkSync(pwfile);
    pg('pg_ctl', [
      '-D', data, '-l', path.join(tmp, 'postgres.log'),
      '-o', '-h 127.0.0.1 -p ' + config.port, '-w', 'start'
    ]);

    admin = new Client({ ...config, database: 'postgres' });
    await admin.connect();
    const verifyCluster = async client => {
      const location = (await client.query('SHOW data_directory')).rows[0].data_directory;
      assert.equal(fs.realpathSync(location), fs.realpathSync(data));
    };
    await verifyCluster(admin);

    await admin.query('CREATE DATABASE ' + database);
    dbOwned = true;
    db = new Client({ ...config, database });
    await db.connect();
    await verifyCluster(db);
    evidence.postgresVersion = (await db.query('SHOW server_version')).rows[0].server_version;

    stage = 'start application and migrations';
    const httpPort = await getPort();
    const base = 'http://127.0.0.1:' + httpPort + '/api/v1';
    app = spawn(process.execPath, ['dist/main.js'], {
      cwd: root,
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        DB_HOST: config.host,
        DB_PORT: String(config.port),
        DB_USERNAME: config.user,
        DB_PASSWORD: config.password,
        DB_DATABASE: database,
        DB_RUN_MIGRATIONS: 'true',
        JWT_SECRET: secret(),
        PORT: String(httpPort)
      }
    });

    const deadline = Date.now() + 45000;
    for (;;) {
      assert.equal(app.exitCode, null, 'Application exited during startup.');
      try {
        const response = await fetch(base + '/villages', {
          redirect: 'error',
          signal: AbortSignal.timeout(1000)
        });
        if (response.status === 401) break;
      } catch {}
      if (Date.now() > deadline) throw Error('Application startup timeout.');
      await sleep(150);
    }

    evidence.migrations = (await db.query('SELECT name FROM migrations ORDER BY id'))
      .rows.map(row => row.name);
    assert.ok(evidence.migrations.length > 0, 'No migrations were recorded.');

    stage = 'create isolated test fixtures';
    const gov = await db.query('SELECT min(id)::text AS id FROM governorate');
    assert.ok(gov.rows[0].id, 'No seeded governorate found.');
    const governorateId = gov.rows[0].id;

    const runtime = {
      base_url: base,
      isolated_test_base_url: base,
      test_environment: 'isolated-disposable',
      allow_test_writes: 'true',
      governorate_id: governorateId
    };

    for (const role of ['admin', 'editor', 'verifier', 'viewer']) {
      const password = secret();
      const email = role + '@village.example.test';
      await db.query(
        'INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES ($1,$2,$3,$4,true)',
        [role, email, await argon2.hash(password), role.toUpperCase()]
      );
      runtime[role + '_email'] = email;
      runtime[role + '_password'] = password;
    }

    const authority = await db.query(
      'INSERT INTO local_authority(governorate_id,name_ar,name_en,authority_type) VALUES ($1,$2,$3,$4) RETURNING id',
      [governorateId, 'Test Local Authority', 'Test Local Authority', 'VILLAGE_COUNCIL']
    );
    runtime.local_authority_id = String(authority.rows[0].id);

    const fixture = await db.query(
      'INSERT INTO village(slug,name_ar,name_en,governorate_id,local_authority_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      ['postman-fixture-' + runId, 'Fixture Village', 'Fixture Village',
       governorateId, runtime.local_authority_id]
    );
    runtime.fixture_village_id = String(fixture.rows[0].id);

    stage = 'run Village Postman collection';
    const run = await runNewman(makeEnvironment(runtime));
    evidence.requests = run.executions.map(execution => ({
      name: execution.item.name,
      method: execution.request.method,
      status: execution.response?.code ?? null,
      assertions: (execution.assertions || []).map(assertion => ({
        name: assertion.assertion,
        passed: !assertion.error && !assertion.skipped
      }))
    }));
    evidence.failures = run.failures.map(failure => ({
      item: failure.source?.name ?? 'collection',
      stage: failure.at,
      errorType: failure.error?.name
    }));
    evidence.requestCount = run.stats.requests.total;
    evidence.totalAssertions = run.stats.assertions.total;
    evidence.passedAssertions = run.stats.assertions.passed;
    evidence.failedAssertions = run.stats.assertions.failed;

    assert.equal(run.failures.length, 0, 'Newman reported request failures.');
    assert.equal(evidence.requestCount, requests.length, 'Some requests did not execute.');
    assert.equal(evidence.failedAssertions, 0, 'Some Postman assertions failed.');
    evidence.databaseChecks = {
      seededGovernorateFound: true,
      testLocalAuthorityCreated: true,
      fixtureVillageCreated: true
    };
    evidence.passed = true;
  } catch (error) {
    evidence.failedStage = stage;
    evidence.errorType = error?.name || 'Error';
    evidence.errorMessage = String(error?.message || error).slice(0, 500);
  } finally {
    try {
      if (app && app.exitCode === null && app.signalCode === null) {
        const done = once(app, 'exit');
        app.kill();
        await Promise.race([done, sleep(5000)]);
      }
      evidence.cleanup.applicationStopped = !app || app.exitCode !== null || app.signalCode !== null;

      if (db) await db.end();
      if (dbOwned) {
        await admin.query('DROP DATABASE ' + database);
        assert.equal(
          (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount,
          0
        );
        evidence.cleanup.databaseRemoved = true;
      }
    } finally {
      try {
        if (admin) await admin.end();
        if (fs.existsSync(path.join(data, 'postmaster.pid'))) {
          pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
        }
        assert.ok(!fs.existsSync(path.join(data, 'postmaster.pid')));
        assert.equal(path.dirname(tmp), root);
        assert.ok(path.basename(tmp).startsWith('.village-postman-'));
        fs.rmSync(tmp, { recursive: true });
        evidence.cleanup.clusterRemoved = !fs.existsSync(tmp);
      } finally {
        evidence.passed = Boolean(
          evidence.passed &&
          evidence.cleanup.applicationStopped &&
          evidence.cleanup.databaseRemoved &&
          evidence.cleanup.clusterRemoved
        );
        evidence.finishedAt = new Date().toISOString();
        fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
        console.log(JSON.stringify({
          passed: evidence.passed,
          requests: evidence.requestCount,
          assertions: evidence.passedAssertions,
          failures: evidence.failures,
          failedStage: evidence.failedStage,
          cleanup: evidence.cleanup,
          report: 'docs/village-postman-results.json'
        }, null, 2));
      }
    }
  }

  if (!evidence.passed) process.exitCode = 1;
}

main().catch(error => {
  console.error('Village runner infrastructure failed:', error.message);
  process.exitCode = 1;
});
