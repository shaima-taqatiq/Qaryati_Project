// From the worktree root: node -r ts-node/register/transpile-only test/live/landmark-postman.cjs
// Runner dependency: npm install --prefix ./node_modules/landmark-postman-tools --no-save newman@6.2.1
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { Client } = require('pg');
const argon2 = require('argon2');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { HttpExceptionFilter } = require('../../src/common/filters/http-exception.filter');
const collection = require('../../postman/Qaryati_Landmarks.postman_collection.json');
const template = require('../../postman/Qaryati_Landmarks_Local.postman_environment.json');
const newman = require(require.resolve('newman', {
  paths: [process.cwd(), resolve('node_modules/landmark-postman-tools')],
}));

function run(environment, selected = collection) {
  return new Promise((done, reject) => {
    newman.run({
      collection: selected, environment, iterationCount: 1, reporters: [],
      ignoreRedirects: true, timeoutRequest: 8000, timeoutScript: 5000, timeout: 120000,
    }, (error, summary) => error ? reject(error) : done(summary.run));
  });
}

async function main() {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const setting = key => compose.match(new RegExp('^\\s*' + key + ':\\s*(\\S+)', 'm'))[1];
  const connection = {
    host: '127.0.0.1', port: 5433, connectionTimeoutMillis: 4000,
    user: setting('POSTGRES_USER'), password: setting('POSTGRES_PASSWORD'),
  };
  const database = 'p4_landmark_postman_' + randomBytes(12).toString('hex');
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  let ownsDatabase = false;
  let app;
  let fixture;
  try {
    await admin.query('CREATE DATABASE ' + database);
    ownsDatabase = true;
    Object.assign(process.env, {
      DB_HOST: connection.host, DB_PORT: String(connection.port), DB_USERNAME: connection.user,
      DB_PASSWORD: connection.password, DB_DATABASE: database, JWT_SECRET: randomBytes(32).toString('hex'),
    });
    const { AppModule } = require('../../src/app.module');
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    let received = 0;
    app.use((_req, _res, next) => { received++; next(); });
    await app.listen(0, connection.host);
    const base = (await app.getUrl()) + '/api/v1';
    fixture = new Client({ ...connection, database });
    await fixture.connect();
    const sql = (query, args) => fixture.query(query, args);
    const values = {
      base_url: base, isolated_test_base_url: base, test_environment: 'isolated-disposable',
      allow_test_writes: 'true', missing_id: '9007199254740991',
    };
    let reviewer;
    let adminId;
    for (const role of ['ADMIN', 'EDITOR', 'VIEWER', 'VERIFIER']) {
      const key = role.toLowerCase();
      const email = key + '@example.test';
      const password = randomBytes(32).toString('hex');
      const hash = await argon2.hash(password, { type: argon2.argon2id });
      const result = await sql('INSERT INTO app_user(username,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id',
        [key, email, hash, role]);
      if (role === 'ADMIN') adminId = Number(result.rows[0].id);
      if (role === 'VERIFIER') reviewer = result.rows[0].id;
      values[key + '_email'] = email;
      values[key + '_password'] = password;
    }
    values.fixture_village_id = String((await sql(
      "INSERT INTO village(slug,name_ar,governorate_id) SELECT 'postman','fixture',min(id) FROM governorate RETURNING id"
    )).rows[0].id);
    values.other_fixture_village_id = String((await sql(
      "INSERT INTO village(slug,name_ar,governorate_id) SELECT 'other-postman','other fixture',min(id) FROM governorate RETURNING id"
    )).rows[0].id);
    values.fixture_source_id = String((await sql(
      "INSERT INTO source(title,source_type) VALUES ('Postman fixture','OTHER') RETURNING id"
    )).rows[0].id);
    values.verified_id = String((await sql(
      "INSERT INTO landmark(village_id,source_id,name,landmark_type,data_status,verified_at,verified_by) " +
      "VALUES ($1,$2,'Reviewed fixture','OTHER','VERIFIED',now(),$3) RETURNING id",
      [values.fixture_village_id, values.fixture_source_id, reviewer]
    )).rows[0].id);
    function environment(overrides) {
      return { ...template, values: template.values.map(entry => ({
        ...entry, value: overrides[entry.key] ?? entry.value,
      })) };
    }

    // Probe the guard against this server, never a developer's default server.
    const blocked = await run(environment({ base_url: base }), { ...collection, item: [collection.item[0].item[0]] });
    assert.equal(blocked.failures.length, 1);
    assert.equal(received, 0, 'The safety guard must skip the request before any HTTP traffic');

    const results = await run(environment(values));
    if (results.failures.length) {
      for (const failure of results.failures) console.error(failure.source?.name, failure.error?.test || failure.error?.name);
      throw new Error(results.failures.length + ' collection failures');
    }
    const expected = collection.item.reduce((count, folder) => count + folder.item.length, 0);
    assert.equal(received, expected);
    assert.equal(results.stats.requests.total, expected);
    assert.equal(results.stats.assertions.total, expected * 2);
    const actions = await sql("SELECT action, count(*)::int AS n FROM audit_log WHERE entity_type='Landmark' GROUP BY action");
    assert.deepEqual(Object.fromEntries(actions.rows.map(row => [row.action, row.n])), { CREATE: 2, UPDATE: 3, DELETE: 1 });
    const replacement = results.executions.find(entry => entry.item.name === 'Advance deletion fixture version');
    const snapshot = replacement.response.json();
    const history = await sql("SELECT * FROM audit_log WHERE entity_type='Landmark' AND entity_id=$1 ORDER BY id", [snapshot.id]);
    assert.deepEqual(history.rows.map(row => row.action), ['CREATE', 'UPDATE', 'DELETE']);
    const deletion = history.rows[2];
    assert.deepEqual(deletion.old_value, snapshot);
    assert.equal(deletion.new_value, null);
    assert.equal(Number(deletion.user_id), adminId);
    assert.equal(deletion.request_id, snapshot.name);
    assert.equal((await sql('SELECT id FROM landmark WHERE id=$1', [snapshot.id])).rowCount, 0);
    console.log('Guard passed (0 HTTP requests). Newman:', expected, 'requests,',
      results.stats.assertions.total, 'assertions, 0 failures. Landmark audit counts verified.');
  } finally {
    try {
      if (app) await app.close();
      if (fixture) await fixture.end();
    } finally {
      try {
        if (ownsDatabase) {
          await admin.query('DROP DATABASE ' + database);
          console.log('Disposable PostgreSQL database removed.');
        }
      } finally { await admin.end(); }
    }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
