// Compile the checked-in module contracts without booting Nest or connecting to PostgreSQL.
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual: equal } = require('node:util');

const docs = path.resolve(__dirname, '../docs');
const output = path.join(docs, 'qaryati.openapi.json');
const sources = [
  ['authentication-users-verification', 'Authentication'],
  ['economic-activities', 'Economic Activities'],
  ['facilities', 'Facilities'],
  ['geocoding', 'Geocoding'],
  ['landmarks', 'Landmarks'],
  ['villages', 'Villages'],
  ['history', 'History'],
  ['geography', 'Geography'],
  ['population', 'Population'],
  ['cultural-elements', 'Cultural Elements'],
  ['sources', 'Sources'],
  ['application', 'Application'],
];
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']);

function walk(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  for (const child of Object.values(value)) walk(child, visit);
}

function checkRefs(document, label) {
  walk(document, obj => {
    if (!Object.hasOwn(obj, '$ref')) return;
    const ref = obj.$ref;
    if (typeof ref !== 'string' || !ref.startsWith('#/')) throw Error(label+' unsupported $ref '+ref);
    let target = document;
    for (const part of decodeURIComponent(ref.slice(2)).split('/')) {
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
      if (!target || !Object.hasOwn(target, key)) throw Error(label+' unresolved $ref '+ref);
      target = target[key];
    }
  });
}

const errorProperties = {
  statusCode: { type: 'integer' }, code: { type: 'string' }, message: { type: 'string' },
  requestId: { type: 'string' }, timestamp: { type: 'string', format: 'date-time' }, path: { type: 'string' },
};
const sharedError = { type: 'object', required: Object.keys(errorProperties),
  properties: { ...errorProperties, fieldErrors: { type: 'array', items: { $ref: '#/components/schemas/FieldError' } } } };

// Keep closed envelopes and narrower status/code constraints at their original call sites.
// Only the known, structurally compatible envelope variants may share this base.
function normalizeError(document, moduleName) {
  const schemas = document.components?.schemas;
  if (!schemas?.ApiError) return;
  const original = schemas.ApiError;
  const core = structuredClone(original);
  if (core.additionalProperties === false) delete core.additionalProperties;
  const props = core.properties ?? {};
  if (equal(props.fieldErrors, sharedError.properties.fieldErrors)) delete props.fieldErrors;
  const codes = props.code?.enum;
  if (Array.isArray(codes) && codes.length && codes.every(c => typeof c === 'string')) delete props.code.enum;
  for (const bound of ['minimum','maximum']) {
    if (Number.isInteger(props.statusCode?.[bound])) delete props.statusCode[bound];
  }
  if (Array.isArray(core.required)) core.required.sort();
  if (!equal(core,{type:'object', properties:errorProperties, required:Object.keys(errorProperties).sort()})) {
    throw Error(moduleName+' incompatible component schemas/ApiError');
  }
  if (!equal(original,core) && (original.additionalProperties === false || codes ||
      original.properties.statusCode.minimum !== undefined || original.properties.statusCode.maximum !== undefined)) {
    const name = moduleName.split('-').map(x=>x[0].toUpperCase()+x.slice(1)).join('')+'ApiError';
    if (Object.hasOwn(schemas,name)) throw Error('Component name already present: '+name);
    walk(document, o=>{ if (o.$ref === '#/components/schemas/ApiError') o.$ref = '#/components/schemas/'+name; });
    // Closed objects must declare all allowed properties in the same subschema.
    schemas[name] = { allOf:[{$ref:'#/components/schemas/ApiError'},original] };
  }
  schemas.ApiError = structuredClone(sharedError);
}

function consolidate(inputs) {
  const team = {openapi:'3.0.3', info:{title:'Qaryati Team API',version:'1.0.0'},
    servers:[{url:'/'}], tags:[], paths:{}, components:{}};
  const tags = new Map(), ids = new Set(), templates = new Map();
  function registerTag(tag) {
    const existing = tags.get(tag.name);
    if (existing && Object.keys(tag).length>1 && !equal(existing,tag) && Object.keys(existing).length>1)
      throw Error('Incompatible tag '+tag.name);
    if (!existing || Object.keys(existing).length===1) tags.set(tag.name,tag);
  }
  for (const {name,tag,document:source} of inputs) {
    const d = structuredClone(source);
    if (d.openapi !== team.openapi) throw Error(name+' unsupported OpenAPI version');
    checkRefs(d,name);
    normalizeError(d,name);
    for (const t of d.tags??[]) registerTag(t);
    for (const [group,components] of Object.entries(d.components??{})) {
      const dest = team.components[group] ??= {};
      for (const [key,value] of Object.entries(components)) {
        const prev = dest[key];
        if (prev && !equal(prev,value)) {
          // An omitted Bearer description can inherit the documented session requirements.
          const {description:a,...left}=prev, {description:b,...right}=value;
          if (group!=='securitySchemes' || key!=='bearerAuth' || !equal(left,right) || (a && b && a!==b))
            throw Error(name+' incompatible component '+group+'/'+key);
          if (b) dest[key]=value;
        } else dest[key]=value;
      }
    }
    for (const [url,item] of Object.entries(d.paths)) {
      const shape = url.replace(/\{[^{}]+\}/g,'{}');
      if (templates.has(shape) && templates.get(shape)!==url) throw Error('Ambiguous path template '+url);
      templates.set(shape,url);
      const shared = Object.fromEntries(Object.entries(item).filter(([k])=>!methods.has(k)));
      const existing = team.paths[url];
      if (existing && !equal(shared,Object.fromEntries(Object.entries(existing).filter(([k])=>!methods.has(k)))))
        throw Error('Incompatible path metadata '+url);
      const dest = team.paths[url] ??= {...shared};
      for (const [method,op] of Object.entries(item).filter(([m])=>methods.has(m))) {
        if (dest[method]) throw Error('Duplicate operation '+method.toUpperCase()+' '+url);
        if (op.operationId && ids.has(op.operationId)) throw Error('Duplicate operationId '+op.operationId);
        if (op.operationId) ids.add(op.operationId);
        op.security ??= d.security ?? [];
        if (!op.tags?.length) op.tags=[tag];
        for (const t of op.tags) registerTag({name:t});
        dest[method]=op;
      }
    }
  }
  team.tags = [...tags.values()];
  checkRefs(team,'team');
  return team;
}

function build() {
  return consolidate(sources.map(([name,tag])=>({name,tag,
    document:JSON.parse(fs.readFileSync(path.join(docs,name+'.openapi.json'),'utf8'))})));
}
// A Windows text checkout may uniformly convert the generated LF artifact to CRLF.
function matchesCheckout(actual, generated) {
  return actual === generated || actual === generated.replaceAll('\n', '\r\n');
}
if (require.main===module) {
  const json=JSON.stringify(build(),null,2)+'\n';
  if (process.argv.includes('--check')) {
    if (!matchesCheckout(fs.readFileSync(output,'utf8'),json)) throw Error('Generated team contract is stale');
  } else fs.writeFileSync(output,json);
  console.log('Team OpenAPI contract: '+output);
}
module.exports={build,consolidate,methods,output,matchesCheckout};
