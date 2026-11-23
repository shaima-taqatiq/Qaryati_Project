// Windows, from the repository root:
// npm install --prefix node_modules/geocoding-postman-tools --no-save newman@6.2.1 @embedded-postgres/windows-x64@16.16.0-beta.19
// npm run build && node test/live/external-api-postman.cjs --isolated
// Without --isolated this only previews the collection, with zero HTTP or SQL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const argon2 = require('argon2');

const root = path.resolve(__dirname, '../..');
const tools = path.join(root, 'node_modules/geocoding-postman-tools/node_modules');
const bin = path.join(tools, '@embedded-postgres/windows-x64/native/bin');
const collectionPath = path.join(root, 'postman/Qaryati_ExternalAPI.postman_collection.json');
const collection = require(collectionPath);
const template = require('../../postman/Qaryati_ExternalAPI_Local.postman_environment.json');
const requests = collection.item.flatMap(folder => folder.item);
const secret = () => randomBytes(36).toString('hex');

async function port() {
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const value = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return value;
}

function runNewman(selected, environment, startItem = () => {}) {
  const newman = require(path.join(tools, 'newman'));
  return new Promise((resolve, reject) => {
    newman.run({ collection: selected, environment, reporters: [], iterationCount: 1,
      ignoreRedirects: true, timeout: 180000, timeoutRequest: 8000, timeoutScript: 5000 },
    (err, summary) => err ? reject(err) : resolve(summary.run)).on('beforeItem', (err,args)=>{ if (!err) startItem(args.item.name); });
  });
}

function restrictProviderFetch() {
  const endpoint = new URL(process.env.NOMINATIM_SEARCH_URL);
  assert.equal(endpoint.hostname,'127.0.0.1');
  assert.equal(endpoint.protocol,'http:');
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (input,options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== endpoint.origin || url.pathname !== '/search') {
      process.send({blockedDestination:true});
      throw new Error('Unexpected geocoding destination');
    }
    return nativeFetch(input,{...options,redirect:'error'});
  };
}

function localProvider() {
  const attempts = [];
  let aborted = 0, item = '';
  const first = { display_name:' Fixture A ', lat:'31.25', lon:'35.5', ignored:true };
  const server = http.createServer((req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const query = url.searchParams.get('q') || '';
    const term = query.split(', ')[0];
    attempts.push({item,query,path:url.pathname,params:Object.fromEntries(url.searchParams),method:req.method,userAgent:req.headers['user-agent']});
    const count = attempts.filter(hit=>hit.query===query).length;
    const json = value => res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
    if (term==='Timeout') { res.on('close',()=>{ if (!res.writableEnded) aborted++; }); return; }
    if (term==='Network') return req.socket.destroy();
    if (term==='Http502' || (term==='Transient' && count===1)) return res.writeHead(502).end();
    if (term==='Http400') return res.writeHead(400).end();
    if (term==='Limited' && count===1) return res.writeHead(429,{'Retry-After':'3'}).end();
    if (term==='BadJson' && count===1) return res.end('{');
    if (term==='BadShape') return json({candidates:[first]});
    if (term==='TooMany') return json(Array(4).fill(first));
    if (term==='BadLatitude') return json([{...first,lat:'90.1'}]);
    if (term==='BadLongitude') return json([{...first,lon:'-181'}]);
    if (term==='Empty' && count===1) return json([]);
    if (term==='Multiple') return json([first,{display_name:'Fixture B',lat:-90,lon:180},{display_name:'Fixture C',lat:90,lon:-180}]);
    if (query==='Single Village, Tubas') return json([{...first,display_name:'Second governorate'}]);
    return json([first]);
  });
  return {server,attempts,startItem:name=>{item=name;},aborted:()=>aborted};
}

async function main() {
  if (!process.argv.includes('--isolated')) {
    console.log('Dry run:', requests.length, 'requests planned. No database or HTTP activity.');
    return;
  }
  const runId = randomBytes(8).toString('hex');
  const database = 'geo_postman_' + runId;
  const evidence = { startedAt: new Date().toISOString(), database, isolation: 'fresh private loopback cluster',
    collectionSha256: createHash('sha256').update(fs.readFileSync(collectionPath)).digest('hex'),
    newmanVersion: require(path.join(tools, 'newman/package.json')).version,
    planned: requests.length, requests: [], failures: [], cleanup: {}, passed: false };
  const tmp = fs.mkdtempSync(path.join(root, '.geo-postman-'));
  const data = path.join(tmp, 'data');
  const pg = (tool, args) => execFileSync(path.join(bin, tool + '.exe'), args,
    { stdio: 'ignore', windowsHide: true, timeout: 90000 });
  const stub = localProvider();
  let blockedDestinations = 0;
  let app, db, admin, dbOwned = false;
  let stage = 'dry-run guard';
  try {
    const dry = await runNewman({ ...collection, item: [requests[0]] }, template);
    assert.equal(dry.stats.requests.total, 0);
    assert.equal(dry.failures.length, 0);
    evidence.dryRunRequests = 0;
    stage = 'cluster initialization';
    const config = { host: '127.0.0.1', port: await port(), user: 'geo_fixture', password: secret(),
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
    stub.server.listen(0,'127.0.0.1');
    await once(stub.server,'listening');
    const searchUrl = 'http://127.0.0.1:'+stub.server.address().port+'/search';
    const httpPort = await port();
    const base = 'http://127.0.0.1:'+httpPort+'/api/v1';
    app = spawn(process.execPath, ['--require',__filename,'dist/main.js'], { cwd:root, windowsHide:true, stdio:['ignore','ignore','ignore','ipc'],
      env:{ ...process.env, NOMINATIM_SEARCH_URL:searchUrl, NOMINATIM_ALLOW_PUBLIC:'false',
        NOMINATIM_USER_AGENT:'Qaryati-Postman-Fixture', NOMINATIM_LANGUAGE:'en', GEOCODING_MAX_ATTEMPTS:'2',
        GEOCODING_ATTEMPT_TIMEOUT_MS:'600', GEOCODING_DEADLINE_MS:'7000', GEOCODING_POSITIVE_TTL_MS:'86400000',
        GEOCODING_EMPTY_TTL_MS:'3000', GEOCODING_MAX_QUEUED:'8', GEOCODING_CACHE_ENTRIES:'1000', DB_HOST:config.host, DB_PORT:String(config.port), DB_USERNAME:config.user,
        DB_PASSWORD:config.password, DB_DATABASE:database, JWT_SECRET:secret(), PORT:String(httpPort) } });
    app.on('message',m=>{ if (m?.blockedDestination) blockedDestinations++; });
    const deadline = Date.now()+40000;
    for (;;) {
      assert.equal(app.exitCode,null);
      try {
        if ((await fetch(base+'/villages/1/location/candidates',{redirect:'error',signal:AbortSignal.timeout(1000)})).status===401) break;
      } catch {}
      if (Date.now()>deadline) throw Error('startup timeout');
      await sleep(100);
    }
    evidence.migrations = (await db.query('SELECT name FROM migrations ORDER BY id')).rows.map(row=>row.name);
    assert.equal(evidence.migrations.length,6);
    stage = 'fixture creation';
    const runtime = { base_url:base, isolated_test_base_url:base, test_environment:'isolated-disposable', allow_test_writes:'true' };
    for (const role of ['admin','editor','verifier','viewer']) {
      const password = secret(), email = role+'@geo.example.test';
      await db.query('INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES ($1,$2,$3,$4,true)',
        [role,email,await argon2.hash(password),role.toUpperCase()]);
      runtime[role+'_email'] = email;
      runtime[role+'_password'] = password;
    }
    for (const {key} of template.values.filter(v=>v.key.startsWith('id_'))) {
      const scenario = key.slice(3);
      const name = scenario==='Twin' ? ' Single   Village ' : ['Single','Region'].includes(scenario) ? 'Single Village' : scenario;
      const result = await db.query('INSERT INTO village(slug,name_ar,name_en,governorate_id) VALUES ($1,$1,$2,$3) RETURNING id',
        ['fixture-'+scenario.toLowerCase(),name,scenario==='Region'?2:1]);
      runtime[key] = String(result.rows[0].id);
    }
    await db.query("INSERT INTO village_location(village_id,latitude,longitude,version,geocode_provider,geocoded_at,updated_by) VALUES ($1,30,34,7,'manual-fixture',now(),(SELECT id FROM app_user WHERE role='EDITOR'))",[runtime.id_Single]);
    await db.query("INSERT INTO audit_log(entity_type,entity_id,action,request_id) VALUES ('VillageLocation',$1,'CREATE','fixture')",[runtime.id_Single]);
    const snapshot = async () => (await db.query('SELECT (SELECT jsonb_agg(v ORDER BY id) FROM village v) villages, (SELECT jsonb_agg(l ORDER BY village_id) FROM village_location l) locations, (SELECT jsonb_agg(a ORDER BY id) FROM audit_log a) audits')).rows[0];
    const before = await snapshot();
    stage = 'collection';
    const run = await runNewman(collection,{ ...template, values:template.values.map(v=>({...v,value:runtime[v.key]})) },stub.startItem);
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
    const expected = {
      'Stored terms override client query':['Single Village',1], 'Different governorate uses a separate key':['Single Village',1],
      'Three ranked candidates':['Multiple',1], 'Genuine empty result':['Empty',1], 'Expired negative cache refresh':['Empty',1],
      'Transient 502 then success':['Transient',2], 'Previously failed response is retried on new lookup':['BadJson',1],
      'Rate limited lookup':['Limited',1], 'Recovery after Retry-After':['Limited',1],
    };
    for (const term of ['BadJson','BadShape','BadLatitude','BadLongitude','TooMany','Http400','Http502','Network','Timeout']) {
      expected[term] = [term,['Http502','Network','Timeout'].includes(term)?2:1];
    }
    const attempts = stub.attempts;
    assert.ok(attempts.every(hit=>evidence.requests.some(req=>req.name===hit.item)));
    for (const req of evidence.requests) {
      const [term,count]=expected[req.name]??['',0];
      const hits=attempts.filter(hit=>hit.item===req.name);
      req.providerAttempts=hits.length;
      assert.equal(hits.length,count,'Attempt count for '+req.name);
      for (const hit of hits) {
        const region=req.name==='Different governorate uses a separate key'?'Tubas':'Jenin';
        assert.deepEqual(hit.params,{q:term+', '+region,limit:'3',format:'jsonv2','accept-language':'en'});
        assert.equal(hit.method,'GET'); assert.equal(hit.path,'/search'); assert.equal(hit.userAgent,'Qaryati-Postman-Fixture');
      }
    }
    assert.equal(stub.aborted(),2); assert.equal(blockedDestinations,0);
    assert.deepEqual(await snapshot(),before);
    evidence.provider = {localStubOnly:true, publicProviderEnabled:false, fetchRestrictedToStub:true, blockedDestinations,
      stubHttpAttempts:attempts.length, timedOutConnectionsAborted:stub.aborted(), retryAfterSeconds:3,
      positiveCacheHit:true, normalizedKeyReused:true, governorateKeySeparated:true, emptyCacheHitAndRefresh:true,
      cooldownSuppressedUncachedRequest:true, cachedSuccessDuringCooldown:true, recoveredAfterCooldown:true};
    evidence.databaseChecks={unchangedVillages:before.villages.length,unchangedLocations:before.locations.length,
      unchangedAuditRows:before.audits.length,addedAuditRows:0,locationVersionAndProvenancePreserved:true};
    evidence.passed = true;
  } catch {
    evidence.failedStage = stage;
  } finally {
    try {
      if (app && app.exitCode===null && app.signalCode===null) {
        const done=once(app,'exit'); app.kill(); await done;
      }
      evidence.cleanup.applicationStopped = true;
      if (stub.server.listening) {
        const stopped = once(stub.server,'close'); stub.server.close(); stub.server.closeAllConnections(); await stopped;
      }
      evidence.cleanup.providerStubStopped = !stub.server.listening;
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
        assert.ok(path.basename(tmp).startsWith('.geo-postman-'));
        fs.rmSync(tmp,{recursive:true});
        evidence.cleanup.clusterRemoved = !fs.existsSync(tmp);
      } finally {
        evidence.passed = Boolean(evidence.passed && evidence.cleanup.applicationStopped &&
          evidence.cleanup.providerStubStopped && evidence.cleanup.databaseRemoved && evidence.cleanup.clusterRemoved);
        evidence.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(root,'docs/external-api-postman-results.json'),JSON.stringify(evidence,null,2)+'\n');
        console.log(JSON.stringify({passed:evidence.passed,requests:evidence.requestCount,assertions:evidence.passedAssertions,
          failures:evidence.failures,failedStage:evidence.failedStage,cleanup:evidence.cleanup}));
      }
    }
  }
  if (!evidence.passed) process.exitCode=1;
}

if (require.main !== module) restrictProviderFetch();
else main().catch(()=>{ console.error('Geocoding verification infrastructure failed. Inspect the sanitized report and cleanup status.'); process.exitCode=1; });
