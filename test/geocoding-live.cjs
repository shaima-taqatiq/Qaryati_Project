// Invoked by run-geocoding-live.ps1 against its newly initialized PostgreSQL cluster.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { realpathSync } = require('node:fs');
const { once } = require('node:events');
const http = require('node:http');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const argon2 = require('argon2');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function run() {
  const env = process.env;
  const root = path.resolve(__dirname, '..');
  const cluster = realpathSync(env.GEO_LIVE_DATA);
  assert.equal(path.dirname(path.dirname(cluster)), root);
  assert.match(path.basename(path.dirname(cluster)), /^\.geo-live-[a-f0-9]{32}$/);
  assert.equal(path.basename(cluster), 'data');
  assert.equal(env.DB_HOST, '127.0.0.1');
  assert.equal(env.DB_DATABASE, 'geo_live_test');
  assert.equal(env.TEST_DB_NAME, 'geo_regression_test');
  const connection = { host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USERNAME, password: env.DB_PASSWORD };
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  try {
    assert.equal(realpathSync((await admin.query('SHOW data_directory')).rows[0].data_directory), cluster);
    console.log('PostgreSQL', (await admin.query('SHOW server_version')).rows[0].server_version);
    await admin.query('CREATE DATABASE geo_live_test');
    await admin.query('CREATE DATABASE geo_regression_test');
  } finally { await admin.end(); }

  const db = new Client({ ...connection, database: env.DB_DATABASE });
  await db.connect();
  const hits = [];
  const first = { display_name: 'Fixture A', lat: '31.25', lon: '35.5' };
  let aborted = 0;
  const stub = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const term = url.searchParams.get('q').split(', ')[0];
    hits.push(term);
    res.setHeader('Content-Type', 'application/json');
    if (term === 'Timeout') {
      res.on('close', () => { if (!res.writableEnded) aborted++; });
      return;
    }
    if (term === 'Failure') res.writeHead(502).end('{}');
    else if (term === 'Limited' && hits.filter(x => x === term).length === 1) {
      res.writeHead(429, { 'Retry-After': '2' }).end('{}');
    } else {
      const matches = term === 'Empty' ? [] : term === 'Ambiguous' ? [first, { ...first, display_name: 'Fixture B' }] : [first];
      res.end(JSON.stringify(matches));
    }
  });
  let app;
  let passed = 0;
  const check = async (name, fn) => { await fn(); console.log('PASS', ++passed, name); };
  try {
    const stubPort = await listen(stub);
    const probe = http.createServer();
    const port = await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const base = 'http://127.0.0.1:' + port + '/api/v1';
    app = spawn(process.execPath, ['dist/main.js'], { cwd: root, windowsHide: true, stdio: 'ignore',
      env: { ...env, PORT: String(port), JWT_SECRET: randomBytes(48).toString('hex'),
        NOMINATIM_SEARCH_URL: 'http://127.0.0.1:' + stubPort + '/search', NOMINATIM_LANGUAGE: 'en',
        NOMINATIM_USER_AGENT: 'Qaryati-Local-Verification', NOMINATIM_ALLOW_PUBLIC: 'false',
        GEOCODING_ATTEMPT_TIMEOUT_MS: '500', GEOCODING_DEADLINE_MS: '7000', GEOCODING_MAX_ATTEMPTS: '2',
        GEOCODING_EMPTY_TTL_MS: '300000', GEOCODING_POSITIVE_TTL_MS: '86400000', GEOCODING_CACHE_ENTRIES: '1000',
        GEOCODING_MAX_QUEUED: '8' } });
    const ids = {};
    const tokens = {};
    const get = (id, token = tokens.VIEWER) => fetch(base + '/villages/' + id + '/location/candidates', {
      headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: AbortSignal.timeout(10000),
    });
    await check('Nest startup and six real migrations', async () => {
      const until = Date.now() + 30000;
      for (;;) {
        assert.equal(app.exitCode, null, 'Nest process exited during startup');
        try { if ((await get(1, null)).status === 401) break; } catch {}
        if (Date.now() >= until) throw new Error('Timed out waiting for Nest');
        await sleep(200);
      }
      assert.equal((await db.query('select * from migrations')).rowCount, 6);
    });
    const password = randomBytes(24).toString('hex');
    const hash = await argon2.hash(password);
    for (const role of ['ADMIN','EDITOR','VERIFIER','VIEWER']) {
      const email = role.toLowerCase() + '@fixture.test';
      await db.query('insert into app_user(username,email,password_hash,role) values($1,$2,$3,$1)', [role,email,hash]);
      await check('JWT login ' + role, async () => {
        const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }) });
        assert.equal(response.status, 200);
        const login = await response.json();
        assert.equal(login.user.role, role);
        assert.ok(login.access_token);
        tokens[role] = login.access_token;
      });
    }
    for (const name of ['Single','Ambiguous','Empty','Failure','Timeout','Limited','Fresh']) {
      ids[name] = Number((await db.query(
        'insert into village(slug,name_ar,name_en,governorate_id) values(lower($1),$1,$1,4) returning id', [name])).rows[0].id);
    }
    await db.query(`insert into village_location(village_id,latitude,longitude,version,geocode_provider,geocoded_at,updated_by)
      values($1,30,34,7,'manual-fixture',now(),(select id from app_user where role='EDITOR'))`, [ids.Single]);
    await db.query("insert into audit_log(entity_type,entity_id,action,request_id) values('VillageLocation',$1,'CREATE','fixture')", [ids.Single]);
    const snapshot = async () => (await db.query(`select
      (select jsonb_agg(v order by id)::text from village v) villages,
      (select jsonb_agg(l order by village_id)::text from village_location l) locations,
      (select jsonb_agg(a order by id)::text from audit_log a) audits`)).rows[0];
    const before = await snapshot();
    const expectError = async (response, status, code) => {
      assert.equal(response.status, status);
      assert.equal((await response.json()).code, code);
    };
    for (const role of Object.keys(tokens)) {
      await check('200 ranked numeric candidate and attribution for ' + role, async () => {
        const res = await get(ids.Single, tokens[role]);
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { villageId: ids.Single, provider: 'nominatim',
          attribution: { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
          candidates: [{ label: 'Fixture A', latitude: 31.25, longitude: 35.5 }] });
        assert.deepEqual(hits, ['Single']);
      });
    }
    for (const [label,id,token,status,code] of [
      ['missing JWT',ids.Fresh,null,401,'UNAUTHORIZED'], ['invalid JWT',ids.Fresh,'invalid',401,'UNAUTHORIZED'],
      ['unsafe ID','9007199254740992',tokens.ADMIN,400,'VALIDATION_ERROR'],
      ['unknown village',900000,tokens.ADMIN,404,'RESOURCE_NOT_FOUND'],
    ]) await check(label + ' skips provider', async () => {
      await expectError(await get(id, token), status, code);
      assert.deepEqual(hits, ['Single']);
    });
    await check('ambiguous matches retain upstream order', async () => {
      const res = await get(ids.Ambiguous);
      assert.equal(res.status, 200);
      assert.deepEqual((await res.json()).candidates.map(x => x.label), ['Fixture A','Fixture B']);
    });
    await check('genuine no-match and negative cache', async () => {
      for (let i = 0; i < 2; i++) {
        const res = await get(ids.Empty);
        assert.equal(res.status, 200);
        assert.deepEqual((await res.json()).candidates, []);
      }
      assert.equal(hits.filter(x => x === 'Empty').length, 1);
    });
    for (const name of ['Failure','Timeout']) await check(name + ' returns 503 after exactly two attempts', async () => {
      await expectError(await get(ids[name]), 503, 'EXTERNAL_SERVICE_UNAVAILABLE');
      assert.equal(hits.filter(x => x === name).length, 2);
      if (name === 'Timeout') {
        for (let i = 0; i < 20 && aborted < 2; i++) await sleep(25);
        assert.equal(aborted, 2);
      }
    });
    await check('429 sets shared cooldown, serves cache and skips uncached outbound calls', async () => {
      await expectError(await get(ids.Limited), 503, 'EXTERNAL_SERVICE_UNAVAILABLE');
      const count = hits.length;
      assert.equal(hits.filter(x => x === 'Limited').length, 1);
      assert.equal((await get(ids.Single)).status, 200);
      await expectError(await get(ids.Fresh), 503, 'EXTERNAL_SERVICE_UNAVAILABLE');
      assert.equal(hits.length, count);
    });
    await check('recovery after Retry-After', async () => {
      await sleep(2100);
      const response = await get(ids.Limited);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).candidates.length, 1);
      assert.equal(hits.filter(x => x === 'Limited').length, 2);
    });
    await check('village and location rows, versions, provenance and all audit rows preserved', async () => {
      assert.deepEqual(await snapshot(), before);
    });
    console.log('Live checks passed:', passed, 'Stub HTTP attempts:', hits.length);
  } finally {
    if (app && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, 'exit');
      app.kill();
      await exited;
    }
    stub.closeAllConnections();
    if (stub.listening) await new Promise(resolve => stub.close(resolve));
    await db.end();
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
