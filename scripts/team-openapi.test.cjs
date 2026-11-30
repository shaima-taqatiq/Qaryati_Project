const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {build,consolidate,methods,output,matchesCheckout} = require('./build-team-openapi.cjs');
const {implementedRoutes,compare} = require('./check-team-openapi-coverage.cjs');

function input(name, route='/'+name, op={responses:{200:{description:'OK'}}}) {
  return {name,tag:name,document:{openapi:'3.0.3', paths:{[route]:{get:op}},components:{schemas:{}}}};
}

test('the checked-in team artifact is reproducible without modifying any input',()=>{
  const text=fs.readFileSync(output,'utf8');
  const generated=JSON.stringify(build(),null,2)+'\n';
  assert.ok(matchesCheckout(text,generated));
  assert.equal(JSON.stringify(build(),null,2)+'\n',generated);
  const d=input('test'),snapshot=structuredClone(d);
  consolidate([d]);assert.deepEqual(d,snapshot);
});

test('checkout comparison accepts uniform line endings and rejects mixed endings or content changes',()=>{
  const generated='one\ntwo\n';
  assert.ok(matchesCheckout('one\r\ntwo\r\n',generated));
  assert.equal(matchesCheckout('one\ntwo\r\n',generated),false);
  assert.equal(matchesCheckout('one\r\nchanged\r\n',generated),false);
});

test('every original operation, payload, response, example and security policy survives',()=>{
  const team=build(), docs=path.dirname(output);
  let count=0;
  for (const file of fs.readdirSync(docs).filter(f=>f.endsWith('.openapi.json') && f!==path.basename(output))) {
    const source=JSON.parse(fs.readFileSync(path.join(docs,file),'utf8'));
    for (const [url,item] of Object.entries(source.paths)) for (const [m,spec] of Object.entries(item)) {
      const actual=structuredClone(team.paths[url][m]);
      if (!methods.has(m)) {assert.deepEqual(actual,spec);continue;}
      count++;
      assert.deepEqual(actual.security,spec.security??source.security??[]);
      if (!spec.security) delete actual.security;
      for (const t of actual.tags) assert.ok(team.tags.some(tag=>tag.name===t));
      if (!spec.tags) delete actual.tags;
      // Only error schema references may have moved to a module-specific specialization.
      const normalized=JSON.parse(JSON.stringify(actual,(k,v)=>k==='$ref' && /^#\/components\/schemas\/[A-Za-z]+ApiError$/.test(v)
        ? '#/components/schemas/ApiError':v));
      assert.deepEqual(normalized,spec,url+' '+m);
    }
  }
  assert.equal(count,84);
  assert.deepEqual(team.servers,[{url:'/'}]);
});

test('error specializations keep optional details, enum restrictions and closed-object semantics',()=>{
  const {schemas}=build().components;
  assert.ok(schemas.ApiError.properties.fieldErrors);
  assert.ok(!schemas.ApiError.required.includes('fieldErrors'));
  for (const [module,name] of [['landmarks','LandmarksApiError'],['authentication-users-verification','AuthenticationUsersVerificationApiError']]) {
    const original=require('../docs/'+module+'.openapi.json').components.schemas.ApiError;
    assert.deepEqual(schemas[name].allOf,[{$ref:'#/components/schemas/ApiError'},original]);
  }
});

test('rejects duplicate operations and ambiguous templates',()=>{
  assert.throws(()=>consolidate([input('a','/x'),input('b','/x')]),/Duplicate operation GET \/x/);
  assert.throws(()=>consolidate([input('a','/{id}'),input('b','/{other}')]),/Ambiguous path/);
});
test('rejects duplicate operation IDs across different paths',()=>{
  const a=input('a'),b=input('b');
  a.document.paths['/a'].get.operationId=b.document.paths['/b'].get.operationId='read';
  assert.throws(()=>consolidate([a,b]),/Duplicate operationId read/);
});
test('rejects incompatible components including unexpected envelope structures',()=>{
  const a=input('a'),b=input('b');
  a.document.components.schemas.Item={type:'string'};
  b.document.components.schemas.Item={type:'integer'};
  assert.throws(()=>consolidate([a,b]),/incompatible component schemas\/Item/);
  b.document.components.schemas.ApiError={type:'integer'};
  assert.throws(()=>consolidate([b]),/incompatible component schemas\/ApiError/);
});
test('reports broken references in their input even if another module could mask them',()=>{
  const a=input('a'),b=input('b');
  a.document.components.schemas.A={properties:{items:{type:'array',items:{$ref:'#/components/schemas/Missing'}}}};
  b.document.components.schemas.Missing={type:'string'};
  assert.throws(()=>consolidate([a,b]),/a unresolved \$ref/);
});
test('shared paths preserve path-level parameters and disjoint methods',()=>{
  const a=input('a','/x/{id}'),b=input('b','/x/{id}');
  const pathItem=b.document.paths['/x/{id}'];
  pathItem.post=pathItem.get;delete pathItem.get;
  const parameters=[{in:'path',name:'id',required:true,schema:{type:'string'}}];
  a.document.paths['/x/{id}'].parameters=pathItem.parameters=parameters;
  const merged=consolidate([a,b]).paths['/x/{id}'];
  assert.deepEqual(merged.parameters,parameters);assert.ok(merged.get && merged.post);
  pathItem.parameters=[];assert.throws(()=>consolidate([a,b]),/Incompatible path metadata/);
});
function fixture(arg="'/:id'") {
  const files={
    'app.module.ts':"import {Module} from '@nestjs/common'; import {Demo} from './demo'; @Module({controllers:[Demo]}) export class AppModule {}",
    'demo.ts':"import {Controller,Get as Read} from '@nestjs/common'; @Controller('/v') export class Demo { @Read("+arg+") get(){} } @Controller('/unused') class Orphan { @Read() x(){} }",
  };
  return implementedRoutes(path.resolve('app.module.ts'),f=>files[path.basename(f)]);
}
test('follows registrations, understands aliases and normalizes route parameters',()=>{
  assert.deepEqual([...fixture()],['GET /v/{id}']);
  assert.deepEqual([...fixture("['a','b']")],['GET /v/a','GET /v/b']);
});
test('refuses dynamic route expressions instead of silently omitting them',()=>{
  assert.throws(()=>fixture('someVariable'),/Unsupported route expression/);
});
test('coverage identifies both missing and extra methods on the same path',()=>{
  assert.deepEqual(compare(fixture(),{paths:{'/v/{id}':{post:{},parameters:[]}}}),{
    implemented:1,documented:1,matched:0,missing:['GET /v/{id}'],extra:['POST /v/{id}'],
  });
});
test('current application graph includes the root and unprefixed resources',()=>{
  const result=compare(implementedRoutes(),build());
  assert.deepEqual(result, {implemented:84, documented:84, matched:84, missing:[], extra:[]});
});

const villages = require('../docs/villages.openapi.json');
const villageRoot = '/api/v1/villages';

test('the standalone village and lookup contract matches all 20 registered operations', () => {
  const selected = new Set([...implementedRoutes()].filter(route => {
    const [, url] = route.split(' ');
    return /^\/(governorates|local-authorities)(\/|$)/.test(url) ||
      /^\/api\/v1\/villages(?:\/\{id\}|\/\{villageId\}\/(?:names|name-origins)(?:\/\{\w+\})?)?$/.test(url);
  }));
  assert.deepEqual(compare(selected, villages), {
    implemented: 20, documented: 20, matched: 20, missing: [], extra: [],
  });
});

test('village and lookup operations declare path parameters, role policy and transport security', () => {
  for (const [url, item] of Object.entries(villages.paths)) {
    for (const [method, op] of Object.entries(item)) {
      const read = method === 'get';
      const lookup = !url.startsWith(villageRoot);
      const expectedRoles = read ? ['ADMIN','EDITOR','VERIFIER','VIEWER']
        : lookup || method === 'delete' ? ['ADMIN'] : ['ADMIN','EDITOR'];
      assert.deepEqual(op['x-roles'], expectedRoles);
      assert.deepEqual(op.security, [
        {bearerAuth: []}, read ? {browserCookie: []} : {browserCookie: [], csrfCookie: [], csrfHeader: []},
      ]);
      const params = (op.parameters ?? []).filter(p => p.in === 'path');
      assert.deepEqual(params.map(p => p.name), [...url.matchAll(/\{(\w+)\}/g)].map(match => match[1]));
      assert.ok(params.every(p => p.required && p.schema.type === 'integer'));
      assert.ok(op.responses['401'] && op.responses['403']);
      if (method === 'delete') assert.equal(op.responses['204'].content, undefined);
      if (method === 'post') assert.equal(Boolean(op.responses['201'].headers?.Location), !lookup);
    }
  }
});

test('village contracts distinguish partial updates, serialized child IDs and supported query fields', () => {
  const schemas = villages.components.schemas;
  assert.deepEqual(schemas.UpdateVillage.required, ['nameAr','governorateId','version']);
  for (const kind of ['VillageName','NameOrigin']) {
    assert.deepEqual(schemas['Update'+kind].required, ['version']);
    assert.equal(schemas[kind+'Record'].properties.id.type, 'string');
    assert.equal(schemas[kind+'Record'].properties.verifiedBy.nullable, true);
  }
  for (const segment of ['names','name-origins']) {
    const list = villages.paths[villageRoot+'/{villageId}/'+segment].get;
    assert.deepEqual(list.parameters.filter(p => p.in === 'query').map(p => p.name), ['page','size','sort']);
    assert.match(list.description, /dataStatus.*400/);
  }
  assert.deepEqual(villages.paths[villageRoot].get.parameters.map(p => p.name),
    ['page','size','search','governorateId','localAuthorityId','sort']);
});

test('remaining module contracts contribute exactly the registered 32 operations', () => {
  const counts = {history:9, geography:7, population:6, 'cultural-elements':5, sources:4, application:1};
  const registered = implementedRoutes();
  for (const [module, count] of Object.entries(counts)) {
    const contract = require('../docs/'+module+'.openapi.json');
    const result = compare(registered, contract);
    assert.equal(result.matched, count, module);
    assert.deepEqual(result.extra, [], module);
    for (const [url, item] of Object.entries(contract.paths)) {
      for (const [method, operation] of Object.entries(item)) {
        const parameters = operation.parameters ?? [];
        assert.deepEqual(parameters.filter(p => p.in === 'path').map(p => p.name),
          [...url.matchAll(/\{(\w+)\}/g)].map(match => match[1]));
        const cookie = method === 'get' ? {browserCookie: []}
          : {browserCookie: [], csrfCookie: [], csrfHeader: []};
        assert.deepEqual(operation.security, [{bearerAuth: []}, cookie]);
        for (const [status, response] of Object.entries(operation.responses)) {
          if (Number(status) < 400) continue;
          const media = response.content['application/json'];
          assert.equal(media.schema.$ref, '#/components/schemas/ApiError');
          assert.equal(media.example.statusCode, Number(status));
        }
      }
    }
  }
});

test('singleton PUT, review and root contracts preserve their distinct responses', () => {
  const {paths} = build();
  for (const suffix of ['location', 'history/overview']) {
    const {put} = paths[villageRoot+'/{villageId}/'+suffix];
    assert.deepEqual(put.responses['200'].content, put.responses['201'].content);
    assert.ok(put.responses['409']);
  }
  const reopen = paths[villageRoot+'/{villageId}/population/{id}/reopen'].post;
  assert.ok(reopen.responses['200']);
  assert.equal(reopen.responses['201'], undefined);
  assert.deepEqual(reopen['x-required-roles'], ['ADMIN', 'VERIFIER']);
  const greeting = paths['/'].get;
  assert.equal(greeting.responses['200'].content['text/html'].example, 'Hello World!');
  assert.ok(greeting.responses['401']);
});

test('documents village-name delete version and stale conflict',()=>{
  const operation = build().paths['/api/v1/villages/{villageId}/names/{nameId}'].delete;
  const version = operation.parameters.find(parameter => parameter.in === 'query' && parameter.name === 'version');
  assert.equal(version.required, true);
  assert.deepEqual(version.schema, {type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER});
  assert.equal(operation.responses['409'].content['application/json'].example.code, 'CONFLICT');
});

test('documents browser session and distinguishes invalid governorate bodies from missing URLs',()=>{
  const {paths} = build();
  const session = paths['/api/v1/auth/browser/session'].get.responses['200'];
  assert.match(session.description, /public user.*session expiry/i);
  for (const operation of [paths['/local-authorities'].post, paths['/local-authorities/{id}'].put,
    paths['/api/v1/villages'].post, paths['/api/v1/villages/{id}'].put]) {
    const media = operation.responses['422'].content['application/json'];
    const error = media.example ?? media.examples.unknownGovernorate.value;
    assert.equal(error.code, 'BUSINESS_RULE_VIOLATION');
    assert.equal(error.fieldErrors[0].field, 'governorateId');
  }
  assert.equal(paths['/local-authorities'].post.responses['404'], undefined);
  assert.equal(paths['/local-authorities/{id}'].put.responses['404'].description, 'Local authority not found.');
});
