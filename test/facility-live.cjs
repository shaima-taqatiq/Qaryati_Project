// Requires the fresh, password-protected cluster created by run-facility-live.ps1.
const assert = require('node:assert/strict');
const path = require('node:path');
const { realpathSync } = require('node:fs');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const argon2 = require('argon2');
const Ajv = require('ajv');
const spec = require('../docs/facilities.openapi.json');

async function run() {
  const env = process.env;
  const root = path.resolve(__dirname, '..');
  const data = realpathSync(env.FACILITY_LIVE_DATA);
  assert.equal(path.dirname(path.dirname(data)), root);
  assert.match(path.basename(path.dirname(data)), /^\.facility-live-[0-9a-f]{32}$/);
  assert.equal(path.basename(data), 'data');
  assert.equal(env.DB_HOST, '127.0.0.1');
  assert.equal(env.DB_DATABASE, 'facility_live_test');
  assert.equal(env.TEST_DB_NAME, 'facility_geography_test');
  const config = {host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USERNAME, password: env.DB_PASSWORD};
  const admin = new Client({...config, database:'postgres'});
  await admin.connect();
  try {
    assert.equal(realpathSync((await admin.query('SHOW data_directory')).rows[0].data_directory), data);
    console.log('PostgreSQL', (await admin.query('SHOW server_version')).rows[0].server_version);
    for (const database of ['facility_live_test','facility_geography_test','facility_village_test']) {
      await admin.query('CREATE DATABASE ' + database);
    }
  } finally { await admin.end(); }

  const db = new Client({...config, database: env.DB_DATABASE});
  await db.connect();
  const rows = async (sql, params) => (await db.query(sql,params)).rows;
  const snapshot = async () => (await rows(`SELECT
    (SELECT jsonb_agg(a ORDER BY id)::text FROM facility a) AS facilities,
    (SELECT jsonb_agg(l ORDER BY id)::text FROM audit_log l) AS audits`))[0];
  const audit = async (trace, actor, action, before, after) => {
    const logs = await rows('SELECT * FROM audit_log WHERE request_id=$1',[trace]);
    assert.equal(logs.length,1);
    const log = logs[0];
    assert.deepEqual([log.user_id,log.entity_type,log.entity_id,log.action,log.request_id],
      [actor,'Facility',String((after ?? before).id),action,trace]);
    assert.deepEqual(log.old_value,before);
    assert.deepEqual(log.new_value,after);
  };
  const collection = '/api/v1/villages/{villageId}/facilities';
  const detail = collection + '/{facilityId}';
  const ajv = new Ajv({strict:false, formats:{'date-time':value => Number.isFinite(Date.parse(value))}});
  ajv.addSchema({components: spec.components},'contract');
  let passed = 0;
  const check = async (label, fn) => { await fn(); console.log('PASS',++passed,label); };
  let app;
  try {
    const probe = net.createServer().listen(0,'127.0.0.1');
    await once(probe,'listening');
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const base = 'http://127.0.0.1:' + port;
    app = spawn(process.execPath,['dist/main.js'],{cwd:root, env:{...env, PORT:String(port)}, windowsHide:true,stdio:'ignore'});
    const tokens = {}, actors = {};
    const call = async (method, url, role, expected, body, trace) => {
      const headers = {};
      if (role) headers.Authorization = 'Bearer ' + (tokens[role] ?? 'invalid');
      if (trace) headers['X-Request-Id'] = trace;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(base + url, {method, headers, body: JSON.stringify(body), signal:AbortSignal.timeout(15000)});
      const text = await res.text();
      const value = text ? JSON.parse(text) : null;
      assert.ok([expected].flat().includes(res.status), method+' '+url+' expected '+expected+' got '+res.status+' '+(value?.code ?? ''));
      if (url.includes('/facilities')) {
        const item = url.split('?')[0].endsWith('/facilities') ? collection : detail;
        const contract = spec.paths[item][method.toLowerCase()].responses[res.status];
        assert.ok(contract, 'Undocumented response '+res.status);
        if (res.status === 204) assert.equal(text,'');
        else assert.ok(ajv.validate('contract'+contract.content['application/json'].schema.$ref,value),JSON.stringify(ajv.errors));
      }
      return {status:res.status,value};
    };
    await check('Built Nest server and six real migrations',async () => {
      const until = Date.now()+30000;
      for (;;) {
        assert.equal(app.exitCode,null,'Nest exited');
        try { if ((await fetch(base+'/api/v1/villages/1/facilities')).status === 401) break; } catch {}
        if (Date.now()>until) throw new Error('Nest startup timeout');
        await sleep(150);
      }
      assert.equal((await rows('SELECT id FROM migrations')).length,6);
    });
    const roles = ['ADMIN','EDITOR','VERIFIER','VIEWER'];
    const password = randomBytes(30).toString('hex');
    const hash = await argon2.hash(password);
    for (const role of roles) await check('JWT login '+role,async () => {
      const email = role.toLowerCase()+'@fixture.test';
      const [user] = await rows('INSERT INTO app_user(username,email,password_hash,role) VALUES($1,$2,$3,$1) RETURNING id',[role,email,hash]);
      actors[role] = user.id;
      const {value} = await call('POST','/api/v1/auth/login',null,200,{email,password});
      assert.equal(value.user.role,role);
      assert.ok(value.access_token);
      tokens[role] = value.access_token;
    });
    const village = async slug => Number((await rows('INSERT INTO village(slug,name_ar,name_en,governorate_id) VALUES($1,$1,$1,4) RETURNING id',[slug]))[0].id);
    const host = await village('facility-host'), other = await village('facility-other');
    const list = '/api/v1/villages/'+host+'/facilities';
    const foreignList = '/api/v1/villages/'+other+'/facilities';
    const parentSnapshot = async () => (await rows(`SELECT
      (SELECT jsonb_agg(v ORDER BY id)::text FROM village v) villages,
      (SELECT jsonb_agg(u - 'password_hash' ORDER BY u->>'id')::text FROM (SELECT to_jsonb(app_user) u FROM app_user) users_json) users`))[0];
    const parents = await parentSnapshot();
    const initial=[];
    for (const [role,facilityType,name] of [['ADMIN','SCHOOL','School'],['EDITOR','CLINIC','Clinic'],['EDITOR','LIBRARY','Clinic'],['ADMIN','OTHER','Stadium'],['ADMIN','COMMUNITY_CENTER','Union'],['EDITOR','PARK','Valley'],['EDITOR','SPORTS','West']]) {
      await check('201 '+role+' '+facilityType+' with database defaults and CREATE audit',async () => {
        const trace = 'create-'+facilityType;
        const {value} = await call('POST',list,role,201,{facilityType,name:' '+name+' ',description:'fixture'},trace);
        assert.ok(Number.isSafeInteger(value.id) && value.id>0);
        assert.deepEqual([value.villageId,value.createdBy,value.version,value.facilityType,value.name],[host,Number(actors[role]),0,facilityType,name]);
        const [dbRow] = await rows('SELECT * FROM facility WHERE id=$1',[value.id]);
        assert.equal(dbRow.created_at.toISOString(),value.createdAt);
        assert.equal(dbRow.updated_at.toISOString(),value.updatedAt);
        await audit(trace,actors[role],'CREATE',null,value);
        initial.push(value);
      });
    }
    await call('POST',foreignList,'EDITOR',201,{facilityType:'CLINIC',name:'Clinic'});
    const first = initial[0], item = list+'/'+first.id;
    for(const role of roles) await check(role+' detail and village-scoped list',async () => {
      assert.deepEqual((await call('GET',item,role,200)).value,first);
      assert.deepEqual((await call('GET',list,role,200)).value,{page:1,size:20,totalElements:7,totalPages:1,content:initial});
    });
    for(const facility of initial) await check('exact facilityType '+facility.facilityType,async () => {
      const {value} = await call('GET',list+'?facilityType='+facility.facilityType,'VIEWER',200);
      assert.equal(value.totalElements,1);
      assert.deepEqual(value.content,[facility]);
    });
    for (const [sort,order] of [['id,asc',[0,1,2,3,4,5,6]],['id,desc',[6,5,4,3,2,1,0]],['name,asc',[1,2,0,3,4,5,6]],['name,desc',[6,5,4,3,0,1,2]],
      ['createdAt,asc',[0,1,2,3,4,5,6]],['createdAt,desc',[6,5,4,3,2,1,0]]]) await check('stable paginated '+sort,async () => {
        const all=[];
        for (const page of [1,2,3,4]) {
          const {value} = await call('GET',list+'?size=2&page='+page+'&sort='+sort,'VIEWER',200);
          assert.deepEqual([value.page,value.size,value.totalPages,value.totalElements],[page,2,4,7]);
          all.push(...value.content);
        }
        assert.deepEqual(all,order.map(i=>initial[i]));
      });
    const replacement = {facilityType:'OTHER',name:'Replaced',version:0};
    let current;
    await check('changed PUT increments once, clears description and writes complete UPDATE audit',async () => {
      current = (await call('PUT',item,'EDITOR',200,replacement,'edit')).value;
      assert.deepEqual(current,{...first,name:'Replaced',facilityType:'OTHER',description:null,version:1,updatedAt:current.updatedAt});
      assert.ok(Date.parse(current.updatedAt)>Date.parse(first.updatedAt));
      await audit('edit',actors.EDITOR,'UPDATE',first,current);
    });
    const unchanged = async fn => { const before=await snapshot(); await fn(); assert.deepEqual(await snapshot(),before); };
    await check('identical PUT leaves every facility and audit row unchanged',() => unchanged(async () => {
      assert.deepEqual((await call('PUT',item,'ADMIN',200,{...replacement,version:1},'noop')).value,current);
    }));
    for(const [method,url,role,status,body] of [
      ['GET',item,null,401],['GET',item,'invalid',401],['GET',foreignList+'/'+first.id,'ADMIN',404],
      ['GET',list+'?size=101','EDITOR',400],['GET',list+'?sort=other,asc','EDITOR',400],
      ['POST',list,'EDITOR',400,{facilityType:'CLINIC',name:' ',createdBy:4}],
      ['POST','/api/v1/villages/9007199254740992/facilities','EDITOR',400,replacement],
      ['POST',list,'VIEWER',403,replacement],['PUT',item,'VERIFIER',403,replacement],
      ['DELETE',item+'?version=1','EDITOR',403],['PUT',foreignList+'/'+first.id,'ADMIN',404,replacement],
      ['DELETE',foreignList+'/'+first.id+'?version=1','ADMIN',404],['PUT',item,'EDITOR',409,replacement],
      ['DELETE',item+'?version=0','ADMIN',409],['DELETE',item+'?version=-1','ADMIN',400],
    ]) await check(method+' '+url+' '+status+' preserves facility and audit state',()=>unchanged(()=>call(method,url,role,status,body)));
    await check('two concurrent PUTs block on the same PostgreSQL row, one commits and one conflicts',async () => {
      await db.query('BEGIN');
      let contenders;
      try {
        await db.query('SELECT id FROM facility WHERE id=$1 FOR UPDATE',[first.id]);
        contenders = Promise.all(['A','B'].map(label=>call('PUT',item,'EDITOR',[200,409],
          {...replacement,name:'Winner '+label,version:1},'race-'+label)));
        const until=Date.now()+7000;
        for (;;) {
          await db.query('SELECT pg_stat_clear_snapshot()');
          const [waiters]=await rows(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database()
            AND wait_event_type='Lock' AND query ILIKE '%facility%' AND query ILIKE '%FOR UPDATE%'`);
          if(waiters.n>=2) break;
          if(Date.now()>until) throw new Error('Both contenders did not reach the row lock');
          await sleep(30);
        }
      } finally { await db.query('COMMIT'); await contenders; }
      const replies=await contenders;
      assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
      const winner=replies.findIndex(r=>r.status===200);
      const next=replies[winner].value;
      assert.equal(next.version,2);
      assert.equal(next.name,'Winner '+['A','B'][winner]);
      await audit('race-'+['A','B'][winner],actors.EDITOR,'UPDATE',current,next);
      assert.equal((await rows("SELECT id FROM audit_log WHERE request_id LIKE 'race-%'")).length,1);
      const [saved]=await rows('SELECT name,version FROM facility WHERE id=$1',[first.id]);
      assert.deepEqual(saved,{name:next.name,version:'2'});
      current=next;
    });
    // This constraint exists only in our new disposable database. The same requests
    // without the designated request ID use the production audit path normally.
    await db.query("ALTER TABLE audit_log ADD CONSTRAINT fixture_audit_failure CHECK(request_id <> 'force-audit-failure')");
    for(const [method,url,body] of [
      ['POST',list,{name:'Rollback',facilityType:'OTHER'}],['PUT',item,{...replacement,version:2,name:'Rollback'}],
      ['DELETE',item+'?version=2',undefined],
    ]) await check('forced '+method+' audit failure returns 500 and rolls back full database state',()=>unchanged(async ()=>{
      const {value}=await call(method,url,'ADMIN',500,body,'force-audit-failure');
      assert.equal(value.code,'INTERNAL_SERVER_ERROR');
    }));
    await check('current DELETE returns 204, hard deletes the child and persists full DELETE audit',async () => {
      await call('DELETE',item+'?version=2','ADMIN',204,undefined,'delete');
      assert.equal((await rows('SELECT id FROM facility WHERE id=$1',[first.id])).length,0);
      await audit('delete',actors.ADMIN,'DELETE',current,null);
      assert.deepEqual(await parentSnapshot(),parents);
    });
    await check('deleted detail and repeated DELETE return 404 with no new audit',()=>unchanged(async ()=>{
      await call('GET',item,'VIEWER',404);
      await call('DELETE',item+'?version=2','ADMIN',404);
    }));
    console.log('Live PostgreSQL checks passed:',passed);
  } finally {
    if(app && app.exitCode===null && app.signalCode===null) {
      const done=once(app,'exit'); app.kill(); await done;
    }
    await db.end();
  }
}
run().catch(err=>{ console.error(err.message); process.exitCode=1; });
