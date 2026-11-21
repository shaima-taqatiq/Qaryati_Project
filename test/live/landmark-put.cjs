// Run from the worktree root: node -r ts-node/register/transpile-only --test test/live/landmark-put.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require('pg');
const argon2 = require('argon2');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { HttpExceptionFilter } = require('../../src/common/filters/http-exception.filter');

test('Landmark PUT over HTTP with isolated PostgreSQL', async () => {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const setting = key => compose.match(new RegExp('^\\s*' + key + ':\\s*(\\S+)', 'm'))[1];
  const connection = {
    host: '127.0.0.1', port: 5433, connectionTimeoutMillis: 4000,
    user: setting('POSTGRES_USER'), password: setting('POSTGRES_PASSWORD'),
  };
  const database = 'p4_landmark_put_' + randomBytes(12).toString('hex');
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
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    fixture = new Client({ ...connection, database });
    await fixture.connect();
    const sql = (query, params) => fixture.query(query, params);
    async function http(method, path, token, body, requestId) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (requestId) headers['X-Request-Id'] = requestId;
      const response = await fetch(base + path, {
        method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      return { status: response.status, body: await response.json(), location: response.headers.get('Location') };
    }

    const password = randomBytes(32).toString('hex');
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const accounts = {};
    for (const role of ['EDITOR', 'ADMIN', 'VIEWER', 'VERIFIER']) {
      const email = role.toLowerCase() + '@example.test';
      const result = await sql('INSERT INTO app_user(username,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id',
        [role, email, hash, role]);
      const login = await http('POST', '/api/v1/auth/login', null, { email, password });
      assert.equal(login.status, 200);
      accounts[role] = { id: Number(result.rows[0].id), token: login.body.access_token };
    }
    const village = (await sql("INSERT INTO village(slug,name_ar,governorate_id) SELECT 'fixture','fixture',min(id) FROM governorate RETURNING id")).rows[0].id;
    const sourceIds = (await sql("INSERT INTO source(title,source_type) VALUES ('Original','BOOK'),('Replacement','OTHER') RETURNING id")).rows.map(r => Number(r.id));
    const list = '/api/v1/villages/' + village + '/landmarks';
    const initial = { name: 'Spring', landmarkType: 'SPRING', sourceId: sourceIds[0], latitude: 0, longitude: 35.123456, description: 'Fixture' };
    const created = await http('POST', list, accounts.ADMIN.token, initial);
    assert.equal(created.status, 201);
    const id = created.body.id;
    const path = list + '/' + id;
    assert.equal(created.location, path);
    const read = async role => http('GET', path, accounts[role].token);
    const put = (role, fields, requestId) => http('PUT', path, accounts[role].token, fields, requestId);
    const reviews = status => sql('UPDATE landmark SET data_status=$1,verified_by=$2,verified_at=now() WHERE id=$3', [status, accounts.VERIFIER.id, id]);
    const audits = async () => (await sql("SELECT * FROM audit_log WHERE entity_type='Landmark' AND entity_id=$1 AND action='UPDATE' ORDER BY id", [id])).rows;
    function checkAudit(log, before, after, role, requestId) {
      assert.deepEqual(log.old_value, before);
      assert.deepEqual(log.new_value, after);
      assert.equal(Number(log.user_id), accounts[role].id);
      assert.equal(log.request_id, requestId);
    }

    await reviews('VERIFIED');
    const visible = await read('VIEWER');
    assert.equal(visible.status, 200);
    const identical = { ...initial, version: visible.body.version };
    for (const role of ['VIEWER', 'VERIFIER']) assert.equal((await put(role, identical)).status, 403);
    assert.equal((await http('PUT', path, null, identical)).status, 401);
    const edit = await put('EDITOR', identical, 'identical');
    assert.equal(edit.status, 200);
    assert.deepEqual(edit.body, { ...visible.body, updatedAt: edit.body.updatedAt,
      version: identical.version + 1, dataStatus: 'PENDING', verifiedAt: null, verifiedBy: null });
    assert.equal((await read('VIEWER')).status, 404);
    assert.equal((await http('GET', list, accounts.VIEWER.token)).body.totalElements, 0);
    checkAudit((await audits())[0], visible.body, edit.body, 'EDITOR', 'identical');

    for (const status of ['DISPUTED', 'REJECTED']) {
      await reviews(status);
      const before = (await read('ADMIN')).body;
      const replacement = { version: before.version, name: status + ' edit', sourceId: sourceIds[1], landmarkType: 'OTHER' };
      const response = await put('ADMIN', replacement, status);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { ...before, ...replacement, version: before.version + 1, updatedAt: response.body.updatedAt,
        latitude: null, longitude: null, description: null });
      checkAudit((await audits()).at(-1), before, response.body, 'ADMIN', status);
    }

    const beforeRace = (await read('EDITOR')).body;
    const racers = ['ADMIN', 'EDITOR'];
    const racePayload = { ...initial, version: beforeRace.version };
    await sql('BEGIN');
    let requests;
    try {
      await sql('SELECT id FROM landmark WHERE id=$1 FOR UPDATE', [id]);
      requests = Promise.all(racers.map(role => put(role, { ...racePayload, name: role }, 'race-' + role)));
      // Hold the row until both HTTP handlers have reached their conditional UPDATE.
      let waiting = 0;
      for (let attempt = 0; attempt < 200 && waiting < 2; attempt++) {
        await sql('SELECT pg_stat_clear_snapshot()');
        waiting = Number((await sql("SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE%'")).rows[0].n);
        if (waiting < 2) await delay(25);
      }
      assert.equal(waiting, 2);
    } finally {
      await sql('ROLLBACK');
    }
    const results = await requests;
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    const index = results.findIndex(r => r.status === 200);
    const winner = results[index].body;
    assert.equal(winner.version, beforeRace.version + 1);
    assert.equal(winner.name, racers[index]);
    assert.deepEqual((await read('EDITOR')).body, winner);
    const logs = await audits();
    assert.equal(logs.length, 4);
    checkAudit(logs.at(-1), beforeRace, winner, racers[index], 'race-' + racers[index]);

    await reviews('VERIFIED');
    const beforeFailure = (await read('VIEWER')).body;
    await sql("ALTER TABLE audit_log ADD CONSTRAINT force_fixture_failure CHECK (request_id <> 'fail-audit')");
    const failed = await put('EDITOR', { ...initial, name: 'Rollback', version: beforeFailure.version }, 'fail-audit');
    assert.equal(failed.status, 500);
    const afterFailure = await read('VIEWER');
    assert.equal(afterFailure.status, 200);
    assert.deepEqual(afterFailure.body, beforeFailure);
    assert.deepEqual(await audits(), logs);
  } finally {
    try {
      if (app) await app.close();
      if (fixture) await fixture.end();
    } finally {
      try { if (ownsDatabase) await admin.query('DROP DATABASE ' + database); }
      finally { await admin.end(); }
    }
  }
});
