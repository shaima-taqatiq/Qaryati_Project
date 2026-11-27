const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {build,consolidate,methods,output} = require('./build-team-openapi.cjs');
const {implementedRoutes,compare} = require('./check-team-openapi-coverage.cjs');

function input(name, route='/'+name, op={responses:{200:{description:'OK'}}}) {
  return {name,tag:name,document:{openapi:'3.0.3', paths:{[route]:{get:op}},components:{schemas:{}}}};
}

test('the checked-in team artifact is reproducible without modifying any input',()=>{
  const text=fs.readFileSync(output,'utf8');
  assert.equal(JSON.stringify(build(),null,2)+'\n',text);
  assert.equal(JSON.stringify(build(),null,2)+'\n',text);
  const d=input('test'),snapshot=structuredClone(d);
  consolidate([d]);assert.deepEqual(d,snapshot);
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
  assert.equal(count,32);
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
  assert.equal(result.implemented,84);assert.equal(result.matched,32);
  assert.equal(result.missing.length,52);assert.deepEqual(result.extra,[]);
  for (const route of ['GET /','GET /governorates','GET /local-authorities','POST /api/v1/villages/{villageId}/population/{id}/reopen'])
    assert.ok(result.missing.includes(route));
});
