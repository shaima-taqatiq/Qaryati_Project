const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  os = require('node:os');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'),
  requireProject = createRequire(path.join(root, 'package.json'));

function requireFile(file, label) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile())
    throw new Error(label + ' is missing; no validation started.');
  fs.accessSync(file, fs.constants.R_OK);
}
function checkReportLocation() {
  for (const directory of [
    path.join(root, '.tmp'),
    path.join(root, '.tmp', 'validation'),
  ]) {
    if (
      fs.existsSync(directory) &&
      (!fs.lstatSync(directory).isDirectory() ||
        fs.lstatSync(directory).isSymbolicLink())
    )
      throw new Error('Validation output must use ordinary owned directories.');
  }
}
function newReportDirectory(kind) {
  checkReportLocation();
  const parent = path.join(root, '.tmp', 'validation');
  fs.mkdirSync(parent, { recursive: true });
  if (
    fs.realpathSync(parent) !==
    path.join(fs.realpathSync(root), '.tmp', 'validation')
  )
    throw new Error('Validation output escaped the repository.');
  return fs.mkdtempSync(path.join(parent, kind + '-'));
}
const sourceHash = (file) =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--preflight-only') || args.length > 1) {
  console.error('Only --preflight-only is supported.');
  process.exit(2);
}
const compiledInputs = [
  'auth/login-response.mapper',
  'auth/dto/login.dto',
  'users/dto/create-user.dto',
  'users/dto/update-user-role.dto',
  'users/dto/update-user-status.dto',
  'verification/dto/update-verification-status.dto',
  'common/errors/error-code',
  'common/auth/roles.decorator',
  'auth/auth.controller',
  'auth/browser-auth.controller',
  'users/users.controller',
  'verification/verification.controller',
  'audit/audit.controller',
];
try {
  if (Number(process.versions.node.split('.')[0]) < 24)
    throw new Error('Node.js 24 or newer is required.');
  for (const input of compiledInputs)
    requireFile(
      path.join(root, 'dist', input + '.js'),
      'Compiled validation input; run the build first',
    );
  requireFile(
    path.join(root, 'docs/authentication-users-verification.openapi.json'),
    'OpenAPI contract',
  );
  requireFile(
    path.join(__dirname, 'fixtures/openapi-3.0-meta-schema.json'),
    'Local OpenAPI meta-schema',
  );
  requireProject('ajv');
  requireProject('ajv-formats');
  requireProject('class-transformer');
  requireProject('class-validator');
  JSON.parse(
    fs.readFileSync(
      path.join(root, 'docs/authentication-users-verification.openapi.json'),
      'utf8',
    ),
  );
  JSON.parse(
    fs.readFileSync(
      path.join(__dirname, 'fixtures/openapi-3.0-meta-schema.json'),
      'utf8',
    ),
  );
  checkReportLocation();
} catch {
  console.error(
    'Preflight rejected: check Node, dependencies, build, local schema, contract and output directories. No resources created.',
  );
  process.exit(2);
}
if (args.includes('--preflight-only')) {
  console.log(
    JSON.stringify({
      status: 'PREFLIGHT_OK',
      execution: 'NOT_EXECUTED',
      databaseAccessed: false,
      reportCreated: false,
    }),
  );
  process.exit(0);
}

const Ajv = requireProject('ajv'),
  addFormats = requireProject('ajv-formats');
const document = JSON.parse(
  fs.readFileSync(
    path.join(root, 'docs/authentication-users-verification.openapi.json'),
    'utf8',
  ),
);
const official = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures/openapi-3.0-meta-schema.json'),
    'utf8',
  ),
);
const originalId = official.id;
delete official.id;
delete official.$schema;
let exclusiveConversions = 0;
function adapt(node) {
  if (!node || typeof node !== 'object') return;
  for (const [flag, bound] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ]) {
    if (typeof node[flag] === 'boolean') {
      if (node[flag] && typeof node[bound] === 'number') {
        node[flag] = node[bound];
        delete node[bound];
        exclusiveConversions++;
      } else if (!node[flag]) delete node[flag];
    }
  }
  Object.values(node).forEach(adapt);
}
adapt(official);
const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: true });
addFormats(ajv);
const validate = ajv.compile(official);
if (!validate(document)) {
  console.log(
    JSON.stringify(
      validate.errors.map((e) => ({
        path: e.instancePath,
        keyword: e.keyword,
        message: e.message,
      })),
      null,
      2,
    ),
  );
  process.exit(1);
}
let references = 0,
  examples = 0;
function resolve(ref) {
  if (!ref.startsWith('#/')) throw Error('Non-local reference');
  const value = ref
    .slice(2)
    .split('/')
    .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((value, key) => value?.[key], document);
  if (value === undefined) throw Error('Unresolved local reference');
  references++;
}
function validateExample(schema, value, location) {
  const check = ajv.compile({ ...schema, components: document.components });
  if (!check(value)) {
    console.log(
      JSON.stringify(
        {
          exampleLocation: location,
          errors: check.errors.map((e) => ({
            path: e.instancePath,
            keyword: e.keyword,
            message: e.message,
          })),
        },
        null,
        2,
      ),
    );
    throw Error('Documentation example does not match its schema');
  }
  examples++;
}
function walk(node, location = '#') {
  if (!node || typeof node !== 'object') return;
  if (node.$ref) resolve(node.$ref);
  const schema = node.schema;
  if (schema && Object.hasOwn(node, 'example'))
    validateExample(schema, node.example, location);
  if (schema && node.examples)
    for (const [name, example] of Object.entries(node.examples))
      if (example && Object.hasOwn(example, 'value'))
        validateExample(schema, example.value, location + '/examples/' + name);
  if (
    (node.type || node.oneOf || node.anyOf || node.properties) &&
    Object.hasOwn(node, 'example') &&
    !schema
  )
    validateExample(node, node.example, location);
  for (const [key, value] of Object.entries(node))
    walk(value, location + '/' + key);
}
walk(document);
const legacy = document.paths['/api/v1/auth/login'].post;
if (
  JSON.stringify(legacy.security) !== '[]' ||
  legacy.responses['200'].content['application/json'].schema.$ref !==
    '#/components/schemas/LoginResponse' ||
  legacy.requestBody.content['application/json'].schema.$ref !==
    '#/components/schemas/LoginRequest'
)
  throw Error('Bearer login metadata does not match its established contract');
const { toLoginResponse } = requireProject(
  './dist/auth/login-response.mapper.js',
);
validateExample(
  { $ref: '#/components/schemas/LoginResponse' },
  toLoginResponse(
    {
      id: '42',
      username: 'synthetic_user',
      email: 'synthetic@example.test',
      role: 'ADMIN',
    },
    'synthetic-token',
  ),
  'actual compiled Bearer response mapper',
);
let dtoExamples = 0;
const { plainToInstance } = requireProject('class-transformer'),
  { validateSync } = requireProject('class-validator');
for (const [route, method, file, className] of [
  ['/api/v1/auth/login', 'post', 'auth/dto/login.dto', 'LoginDto'],
  ['/api/v1/auth/browser/login', 'post', 'auth/dto/login.dto', 'LoginDto'],
  ['/api/v1/users', 'post', 'users/dto/create-user.dto', 'CreateUserDto'],
  [
    '/api/v1/users/{id}/role',
    'patch',
    'users/dto/update-user-role.dto',
    'UpdateUserRoleDto',
  ],
  [
    '/api/v1/users/{id}/status',
    'patch',
    'users/dto/update-user-status.dto',
    'UpdateUserStatusDto',
  ],
  [
    '/api/v1/verification/village-names/{id}/status',
    'patch',
    'verification/dto/update-verification-status.dto',
    'UpdateVerificationStatusDto',
  ],
  [
    '/api/v1/verification/name-origins/{id}/status',
    'patch',
    'verification/dto/update-verification-status.dto',
    'UpdateVerificationStatusDto',
  ],
]) {
  const example =
    document.paths[route][method].requestBody.content['application/json']
      .example;
  const DTO = requireProject('./dist/' + file + '.js')[className];
  const errors = validateSync(plainToInstance(DTO, example), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length)
    throw Error('Request example fails actual DTO validation: ' + route);
  dtoExamples++;
}

const declaredCodes = document.components.schemas.ApiError.properties.code.enum;
const actualCodes = Object.values(
  requireProject('./dist/common/errors/error-code.js').ErrorCode,
);
if (
  JSON.stringify([...declaredCodes].sort()) !==
  JSON.stringify([...actualCodes].sort())
)
  throw Error('Error code enum mismatch');
let operations = 0,
  responsePolicies = 0,
  mediaTypeExamples = 0;
for (const item of Object.values(document.paths))
  for (const operation of Object.values(item)) {
    if (!operation.responses) continue;
    operations++;
    for (const [status, response] of Object.entries(operation.responses)) {
      for (const [header, value] of [
        ['Cache-Control', 'no-store'],
        ['Pragma', 'no-cache'],
      ]) {
        const ref = response.headers?.[header]?.$ref;
        if (!ref) throw Error('Missing response cache policy');
        const declaration = ref
          .slice(2)
          .split('/')
          .reduce((value, key) => value?.[key], document);
        if (declaration?.schema?.enum?.[0] !== value)
          throw Error('Response cache policy mismatch');
      }
      responsePolicies++;
      if (status === '415') {
        const example = response.content['application/json'].example;
        if (
          example.statusCode !== 415 ||
          example.code !== 'UNSUPPORTED_MEDIA_TYPE' ||
          example.message !== 'JSON required'
        )
          throw Error('HTTP 415 example mismatch');
        mediaTypeExamples++;
      }
    }
  }
const { PATH_METADATA, METHOD_METADATA, HTTP_CODE_METADATA } = requireProject(
  '@nestjs/common/constants',
);
const { RequestMethod } = requireProject('@nestjs/common');
const { ROLES_KEY } = requireProject('./dist/common/auth/roles.decorator.js');
const actualOperations = [];
for (const [file, name] of [
  ['auth/auth.controller', 'AuthController'],
  ['auth/browser-auth.controller', 'BrowserAuthController'],
  ['users/users.controller', 'UsersController'],
  ['verification/verification.controller', 'VerificationController'],
  ['audit/audit.controller', 'AuditController'],
]) {
  const controller = requireProject('./dist/' + file + '.js')[name];
  const prefix = Reflect.getMetadata(PATH_METADATA, controller);
  for (const key of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = controller.prototype[key];
    if (typeof handler !== 'function') continue;
    const method = Reflect.getMetadata(METHOD_METADATA, handler);
    if (method === undefined) continue;
    const verb = RequestMethod[method].toLowerCase();
    const route = (
      '/' +
      prefix +
      '/' +
      Reflect.getMetadata(PATH_METADATA, handler)
    )
      .replace(/\/+/g, '/')
      .replace(/\/$/, '')
      .replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
    const op = document.paths[route]?.[verb];
    const status =
      Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
      (verb === 'post' ? 201 : 200);
    const roles =
      Reflect.getMetadata(ROLES_KEY, handler) ??
      Reflect.getMetadata(ROLES_KEY, controller) ??
      [];
    if (
      !op?.responses[String(status)] ||
      JSON.stringify(op['x-required-roles']) !== JSON.stringify(roles)
    )
      throw Error('Controller/status/roles mismatch');
    actualOperations.push(verb + ' ' + route);
  }
}
const declaredOperations = Object.entries(document.paths).flatMap(
  ([route, item]) => Object.keys(item).map((method) => method + ' ' + route),
);
if (
  JSON.stringify(declaredOperations.sort()) !==
  JSON.stringify(actualOperations.sort())
)
  throw Error('Controller path/method mismatch');
const mdFiles = [
  'README.md',
  'docs/authentication-users-verification-api.md',
  'docs/authentication-architecture.md',
  'docs/browser-auth-security-evidence.md',
  'docs/adr/009-dual-authentication-transports.md',
  'docs/adr/010-browser-cookie-csrf-origin.md',
  'docs/adr/011-browser-session-lifecycle.md',
];
let links = 0;
for (const file of mdFiles)
  for (const match of fs
    .readFileSync(path.join(root, file), 'utf8')
    .matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^[a-z]+:\/\//i.test(target)) continue;
    if (
      !fs.existsSync(
        path.resolve(
          path.dirname(path.join(root, file)),
          decodeURIComponent(target),
        ),
      )
    )
      throw Error('Broken documentation link');
    links++;
  }
const report = {
  date: new Date().toISOString(),
  status: 'PASS',
  openapi: document.openapi,
  officialMetaSchema: originalId,
  metaSchemaValidation:
    'PASS (installed Ajv with explicit draft-04 bound adaptation)',
  exclusiveBoundConversions: exclusiveConversions,
  resolvedReferences: references,
  schemaValidatedExamples: examples,
  compiledDtoExamples: dtoExamples,
  operations,
  controllerMethodPathRoleAndStatusMatch: true,
  errorCodeEnumMatchesCompiledCode: true,
  http415Examples: mediaTypeExamples,
  responseCachePolicies: responsePolicies,
  documentationLinksChecked: links,
  applicationStarted: false,
  databaseAccessed: false,
};
report.tooling = {
  node: process.versions.node,
  sourceSha256: sourceHash(__filename),
  contractSha256: sourceHash(
    path.join(root, 'docs/authentication-users-verification.openapi.json'),
  ),
  metaSchemaSha256: sourceHash(
    path.join(__dirname, 'fixtures/openapi-3.0-meta-schema.json'),
  ),
};
const reportDirectory = newReportDirectory('openapi');
fs.writeFileSync(
  path.join(reportDirectory, 'openapi-results.json'),
  JSON.stringify(report, null, 2),
  { flag: 'wx' },
);
console.log('New report directory: ' + path.relative(root, reportDirectory));
console.log(JSON.stringify(report, null, 2));
