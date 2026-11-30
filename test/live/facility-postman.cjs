// Windows, from the repository root:
// npm install --prefix node_modules/facility-postman-tools --no-save newman@6.2.1 @embedded-postgres/windows-x64@16.16.0-beta.19
// npm run build && node test/live/facility-postman.cjs --isolated
// Without --isolated this only previews the collection, with zero HTTP or SQL.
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
const tools = path.join(root, 'node_modules/facility-postman-tools/node_modules');
const bin = path.join(tools, '@embedded-postgres/windows-x64/native/bin');
const collectionPath = path.join(root, 'postman/Qaryati_Facilities.postman_collection.json');
const collection = require(collectionPath);
const template = require('../../postman/Qaryati_Facilities_Local.postman_environment.json');
const requests = collection.item.flatMap(folder => folder.item);
const secret = () => randomBytes(36).toString('hex');

async function port() {
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const value = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return value;
}

function runNewman(selected, environment) {
  const newman = require(path.join(tools, 'newman'));
  return new Promise((resolve, reject) => {
    newman.run({ collection: selected, environment, reporters: [], iterationCount: 1,
      ignoreRedirects: true, timeout: 180000, timeoutRequest: 8000, timeoutScript: 5000 },
    (err, summary) => err ? reject(err) : resolve(summary.run));
  });
}

async function main() {
  if (!process.argv.includes('--isolated')) {
    console.log('Dry run:', requests.length, 'requests planned. No database or HTTP activity.');
    return;
  }
  const runId = randomBytes(8).toString('hex');
  const database = 'facility_postman_' + runId;
  const evidence = { startedAt: new Date().toISOString(), database, isolation: 'fresh private loopback cluster',
    collectionSha256: createHash('sha256').update(fs.readFileSync(collectionPath)).digest('hex'),
    newmanVersion: require(path.join(tools, 'newman/package.json')).version,
    planned: requests.length, requests: [], failures: [], cleanup: {}, passed: false };
  const tmp = fs.mkdtempSync(path.join(root, '.facility-postman-'));
  const data = path.join(tmp, 'data');
  const pg = (tool, args) => execFileSync(path.join(bin, tool + '.exe'), args,
    { stdio: 'ignore', windowsHide: true, timeout: 90000 });
  let app, db, admin, dbOwned = false;
  let stage = 'dry-run guard';
  try {
    const dry = await runNewman({ ...collection, item: [requests[0]] }, template);
    assert.equal(dry.stats.requests.total, 0);
    assert.equal(dry.failures.length, 0);
    evidence.dryRunRequests = 0;
    stage = 'cluster initialization';
    const config = { host: '127.0.0.1', port: await port(), user: 'facility_fixture', password: secret(),
      connectionTimeoutMillis: 5000 };
    const pwfile = path.join(tmp, 'init-password');
    fs.writeFileSync(pwfile, config.password, { mode: 0o600, flag: 'wx' });
    pg('initdb', ['-D',data,'-U',config.user,'--auth=scram-sha-256','--encoding=UTF8','--locale=C','--pwfile='+pwfile]);
    fs.unlinkSync(pwfile);
    pg('pg_ctl', ['-D',data,'-l',path.join(tmp,'postgres.log'),'-o','-h 127.0.0.1 -p '+config.port,'-w','start']);
    admin = new Client({ ...config, database:'postgres' });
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
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,database);
    evidence.postgresVersion = (await db.query('SHOW server_version')).rows[0].server_version;
    stage = 'application startup';
    const httpPort = await port();
    const base = 'http://127.0.0.1:'+httpPort+'/api/v1';
    app = spawn(process.execPath, ['dist/main.js'], { cwd:root, windowsHide:true, stdio:'ignore',
      env:{ ...process.env, DB_HOST:config.host, DB_PORT:String(config.port), DB_USERNAME:config.user,
        DB_PASSWORD:config.password, DB_DATABASE:database, JWT_SECRET:secret(), PORT:String(httpPort) } });
    const deadline = Date.now()+40000;
    for (;;) {
      assert.equal(app.exitCode,null);
      try {
        if ((await fetch(base+'/villages/1/facilities',{redirect:'error',signal:AbortSignal.timeout(1000)})).status===401) break;
      } catch {}
      if (Date.now()>deadline) throw Error('startup timeout');
      await sleep(100);
    }
    evidence.migrations = (await db.query('SELECT name FROM migrations ORDER BY id')).rows.map(row=>row.name);
    assert.equal(evidence.migrations.length,6);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM facility')).rows[0].n,0);
    stage = 'fixture creation';
    const runtime = { base_url:base, isolated_test_base_url:base, test_environment:'isolated-disposable', allow_test_writes:'true' };
    for (const role of ['admin','editor','verifier','viewer']) {
      const password = secret(), email = role+'@facility.example.test';
      await db.query('INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES ($1,$2,$3,$4,true)',
        [role,email,await argon2.hash(password),role.toUpperCase()]);
      runtime[role+'_email'] = email;
      runtime[role+'_password'] = password;
    }
    for (const role of ['admin','editor']) {
      runtime[role+'_id'] = String((await db.query('SELECT id FROM app_user WHERE username=$1',[role])).rows[0].id);
    }
    for (const slug of ['village','other_village']) {
      runtime[slug] = String((await db.query(
        'INSERT INTO village(slug,name_ar,governorate_id) SELECT $1,$1,min(id) FROM governorate RETURNING id',[slug])).rows[0].id);
    }
    stage = 'collection';
    const run = await runNewman(collection,{ ...template, values:template.values.map(v=>({...v,value:runtime[v.key]})) });
    evidence.requests = run.executions.map(e=>({ name:e.item.name, method:e.request.method, status:e.response?.code ?? null,
      assertions:(e.assertions??[]).map(a=>({name:a.assertion,passed:!a.error && !a.skipped})) }));
    evidence.failures = run.failures.map(f=>({item:f.source?.name ?? 'collection',stage:f.at,errorType:f.error?.name}));
    evidence.requestCount = run.stats.requests.total;
    evidence.passedAssertions = evidence.requests.flatMap(r=>r.assertions).filter(a=>a.passed).length;
    evidence.totalAssertions = run.stats.assertions.total;
    evidence.failedAssertions = run.stats.assertions.failed;
    assert.equal(run.failures.length,0);
    assert.equal(evidence.requestCount,requests.length);
    assert.equal(evidence.passedAssertions,requests.length*2);
    stage = 'database verification';
    const response = name => JSON.parse(run.executions.find(e=>e.item.name===name).response.stream.toString());
    const keys = ['SCHOOL','CLINIC','LIBRARY','COMMUNITY_CENTER','PARK','SPORTS','OTHER','foreign'];
    const initial = Object.fromEntries(keys.map(key=>[key,response('Create '+key)]));
    const school = response('Change school'), clinic = response('Change retained clinic');
    const expected = keys.map((key,i)=>['create-'+key,'CREATE',i%2?'admin':'editor',null,initial[key]]);
    const oversized = run.executions.find(e=>e.item.name==='Oversized request ID');
    const oversizedRecord = oversized.response.json();
    expected.push([oversized.response.headers.get('X-Request-Id'),'CREATE','editor',null,oversizedRecord]);
    expected.push(['replace-school','UPDATE','admin',initial.SCHOOL,school],
      ['replace-clinic','UPDATE','editor',initial.CLINIC,clinic],
      ['delete-school','DELETE','admin',school,null]);
    expected.push(['cleanup-oversized-facility','DELETE','admin',oversizedRecord,null]);
    const logs = (await db.query("SELECT * FROM audit_log WHERE entity_type='Facility' ORDER BY id")).rows;
    assert.equal(logs.length,expected.length);
    for (const [i,[trace,action,role,before,after]] of expected.entries()) {
      const log = logs[i];
      assert.deepEqual([log.request_id,log.action,String(log.user_id),Number(log.entity_id),log.old_value,log.new_value],
        [trace,action,runtime[role+'_id'],(after??before).id,before,after]);
    }
    const rows = (await db.query('SELECT id,village_id AS "villageId",facility_type AS "facilityType",name,description,created_by AS "createdBy",created_at AS "createdAt",updated_at AS "updatedAt",version FROM facility ORDER BY id')).rows;
    for (const row of rows) {
      for (const k of ['id','villageId','createdBy','version']) row[k]=Number(row[k]);
      for (const k of ['createdAt','updatedAt']) row[k]=row[k].toISOString();
    }
    assert.deepEqual(rows,[clinic,...keys.slice(2).map(k=>initial[k])]);
    assert.deepEqual(response('Current no-op'),school);
    evidence.databaseChecks = {remainingRows:rows.length, persistedRowsMatchHttp:true, hardDeletionVerified:true,
      foreignVillageFacilityUnchanged:true, auditRows:logs.length, actions:{CREATE:9,UPDATE:2,DELETE:2},
      actorsEntityIdsRequestIdsAndSnapshotsMatched:true, identicalPutPreservesVersionTimestampAndAudit:true};
    const baseRoute='/api/v1/villages/:villageId/facilities';
    evidence.coveredEndpoints=['GET '+baseRoute,'GET '+baseRoute+'/:facilityId','POST '+baseRoute,
      'PUT '+baseRoute+'/:facilityId','DELETE '+baseRoute+'/:facilityId?version=:version'];
    evidence.passed = true;
  } catch {
    evidence.failedStage = stage;
  } finally {
    try {
      if (app && app.exitCode===null && app.signalCode===null) {
        const done=once(app,'exit'); app.kill(); await done;
      }
      evidence.cleanup.applicationStopped = true;
      if (db) await db.end();
      if (dbOwned) {
        await admin.query('DROP DATABASE '+database);
        assert.equal((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[database])).rowCount,0);
        evidence.cleanup.databaseRemoved = true;
      }
    } finally {
      try {
        if (admin) await admin.end();
        if (fs.existsSync(path.join(data,'postmaster.pid'))) pg('pg_ctl',['-D',data,'-m','fast','-w','stop']);
        assert.ok(!fs.existsSync(path.join(data,'postmaster.pid')));
        assert.equal(path.dirname(tmp),root);
        assert.ok(path.basename(tmp).startsWith('.facility-postman-'));
        fs.rmSync(tmp,{recursive:true});
        evidence.cleanup.clusterRemoved = !fs.existsSync(tmp);
      } finally {
        evidence.passed = Boolean(evidence.passed && evidence.cleanup.applicationStopped &&
          evidence.cleanup.databaseRemoved && evidence.cleanup.clusterRemoved);
        evidence.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(root,'docs/facility-postman-results.json'),JSON.stringify(evidence,null,2)+'\n');
        console.log(JSON.stringify({passed:evidence.passed,requests:evidence.requestCount,assertions:evidence.passedAssertions,
          failures:evidence.failures,failedStage:evidence.failedStage,cleanup:evidence.cleanup}));
      }
    }
  }
  if (!evidence.passed) process.exitCode=1;
}

main().catch(()=>{ console.error('Facilities verification infrastructure failed. Inspect the sanitized report and cleanup status.'); process.exitCode=1; });
