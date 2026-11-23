// Windows, from the repository root:
// npm install --prefix node_modules/cultural-postman-tools --no-save newman@6.2.1 @embedded-postgres/windows-x64@16.16.0-beta.19
// npm run build && node test/live/cultural-element-postman.cjs --isolated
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
const tools = path.join(root, 'node_modules/cultural-postman-tools/node_modules');
const bin = path.join(tools, '@embedded-postgres/windows-x64/native/bin');
const collectionPath = path.join(root, 'postman/Qaryati_CulturalElements.postman_collection.json');
const collection = require(collectionPath);
const template = require('../../postman/Qaryati_CulturalElements_Local.postman_environment.json');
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
  const database = 'cultural_postman_' + runId;
  const evidence = { startedAt: new Date().toISOString(), database, isolation: 'fresh private loopback cluster',
    collectionSha256: createHash('sha256').update(fs.readFileSync(collectionPath)).digest('hex'),
    newmanVersion: require(path.join(tools, 'newman/package.json')).version,
    planned: requests.length, requests: [], failures: [], cleanup: {}, passed: false };
  const tmp = fs.mkdtempSync(path.join(root, '.cultural-postman-'));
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
    const config = { host: '127.0.0.1', port: await port(), user: 'cultural_fixture', password: secret(),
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
        if ((await fetch(base+'/villages/1/cultural-elements',{redirect:'error',signal:AbortSignal.timeout(1000)})).status===401) break;
      } catch {}
      if (Date.now()>deadline) throw Error('startup timeout');
      await sleep(100);
    }
    evidence.migrations = (await db.query('SELECT name FROM migrations ORDER BY id')).rows.map(row=>row.name);
    assert.deepEqual(evidence.migrations,['CreateTables1700000000000','SeedGovernorates1700000000001']);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM cultural_element')).rows[0].n,0);
    stage = 'fixture creation';
    const runtime = { base_url:base, isolated_test_base_url:base, test_environment:'isolated-disposable', allow_test_writes:'true' };
    for (const role of ['admin','editor','verifier','viewer']) {
      const password = secret(), email = role+'@cultural.example.test';
      await db.query('INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES ($1,$2,$3,$4,true)',
        [role,email,await argon2.hash(password),role.toUpperCase()]);
      runtime[role+'_email'] = email;
      runtime[role+'_password'] = password;
    }
    const insertId = async (sql,params) => String((await db.query(sql,params)).rows[0].id);
    for (const role of ['admin','editor','verifier']) runtime[role+'_id'] = await insertId('SELECT id FROM app_user WHERE username=$1',[role]);
    for (const key of ['village','other_village']) runtime[key] = await insertId(
      'INSERT INTO village(slug,name_ar,governorate_id) SELECT $1,$1,min(id) FROM governorate RETURNING id',[key]);
    for (const key of ['source','second_source']) runtime[key] = await insertId(
      "INSERT INTO source(title,source_type) VALUES ($1,'BOOK') RETURNING id",[key]);
    for (const [key,status,category,name] of [['verified','VERIFIED','CRAFT','Alpha'],['disputed','DISPUTED','FOOD','Bravo'],
      ['rejected','REJECTED','OTHER','Charlie'],['foreign','VERIFIED','FOOD','Outside']]) {
      runtime[key] = await insertId(
        'INSERT INTO cultural_element(village_id,source_id,created_by,verified_by,verified_at,data_status,category,name) VALUES ($1,$2,$3,$4,now(),$5,$6,$7) RETURNING id',
        [key==='foreign'?runtime.other_village:runtime.village,runtime.source,runtime.admin_id,runtime.verifier_id,status,category,name]);
    }
    // Project PostgreSQL rows independently into the published JSON representation.
    const readRow = async id => {
      const {rows} = await db.query('SELECT id, village_id AS "villageId", category, name, description, source_id AS "sourceId", data_status AS "dataStatus", created_by AS "createdBy", created_at AS "createdAt", updated_at AS "updatedAt", verified_by AS "verifiedBy", verified_at AS "verifiedAt", version FROM cultural_element WHERE id=$1',[id]);
      if (!rows.length) return null;
      const row = rows[0];
      for (const field of ['id','villageId','sourceId','createdBy','verifiedBy','version']) if (row[field]!==null) row[field]=Number(row[field]);
      for (const field of ['createdAt','updatedAt','verifiedAt']) if (row[field]) row[field]=row[field].toISOString();
      return row;
    };
    const foreignBefore = await readRow(runtime.foreign);
    stage = 'collection';
    const run = await runNewman(collection,{ ...template, values:template.values.map(v=>({...v,value:runtime[v.key]})) });
    evidence.requests = run.executions.map(e=>({ name:e.item.name, method:e.request.method, status:e.response?.code ?? null,
      assertions:(e.assertions??[]).map(a=>({name:a.assertion,passed:!a.error && !a.skipped})) }));
    evidence.failures = run.failures.map(f=>({item:f.source?.name ?? 'collection',stage:f.at,errorType:f.error?.name}));
    evidence.requestCount = run.stats.requests.total;
    evidence.passedAssertions = evidence.requests.flatMap(r=>r.assertions).filter(a=>a.passed).length;
    evidence.failedAssertions = run.stats.assertions.failed;
    assert.equal(run.failures.length,0);
    assert.equal(evidence.requestCount,requests.length);
    assert.equal(evidence.passedAssertions,requests.length*2);
    stage = 'database verification';
    const reply = name => JSON.parse(run.executions.find(e=>e.item.name===name).response.stream.toString());
    const created = reply('Create as editor'), second = reply('Create as admin'), updated = reply('Update created element');
    const audits = (await db.query("SELECT * FROM audit_log WHERE entity_type='CulturalElement' ORDER BY id")).rows;
    const expected = [
      ['create-editor','CREATE','editor',null,created], ['create-admin','CREATE','admin',null,second],
      ['replace','UPDATE','admin',created,updated],
      ...['verified','disputed','rejected'].map(k=>['replace-'+k,'UPDATE','editor',reply('Read '+k+' fixture'),reply('Update '+k+' fixture')]),
      ['delete','DELETE','admin',updated,null],
    ];
    assert.equal(audits.length,expected.length);
    for (const [i,[trace,action,role,before,after]] of expected.entries()) {
      const log=audits[i];
      assert.deepEqual([log.request_id,log.action,String(log.user_id),Number(log.entity_id),log.old_value,log.new_value],
        [trace,action,runtime[role+'_id'],(after??before).id,before,after]);
    }
    assert.deepEqual(await readRow(created.id),null);
    assert.deepEqual(await readRow(second.id),second);
    for (const k of ['verified','disputed','rejected']) assert.deepEqual(await readRow(runtime[k]),reply('Update '+k+' fixture'));
    assert.deepEqual(await readRow(runtime.foreign),foreignBefore);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM cultural_element')).rows[0].n,5);
    evidence.databaseChecks = { persistedElements:5, deletedElementAbsent:true, foreignFixtureUnchanged:true,
      auditRows:audits.length, actions:{CREATE:2,UPDATE:4,DELETE:1}, actorsRequestIdsAndSnapshotsMatched:true };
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
        assert.ok(path.basename(tmp).startsWith('.cultural-postman-'));
        fs.rmSync(tmp,{recursive:true});
        evidence.cleanup.clusterRemoved = !fs.existsSync(tmp);
      } finally {
        evidence.passed = Boolean(evidence.passed && evidence.cleanup.applicationStopped &&
          evidence.cleanup.databaseRemoved && evidence.cleanup.clusterRemoved);
        evidence.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(root,'docs/cultural-element-postman-results.json'),JSON.stringify(evidence,null,2)+'\n');
        console.log(JSON.stringify({passed:evidence.passed,requests:evidence.requestCount,assertions:evidence.passedAssertions,
          failures:evidence.failures,failedStage:evidence.failedStage,cleanup:evidence.cleanup}));
      }
    }
  }
  if (!evidence.passed) process.exitCode=1;
}

main().catch(()=>{ console.error('Cultural Element verification infrastructure failed. Inspect the sanitized report and cleanup status.'); process.exitCode=1; });
