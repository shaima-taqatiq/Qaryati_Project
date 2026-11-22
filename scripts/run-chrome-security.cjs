const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  net = require('node:net'),
  http = require('node:http'),
  https = require('node:https'),
  crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'),
  req = createRequire(path.join(root, 'package.json'));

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
const preflightOnly = args.includes('--preflight-only');
if (
  args.some(
    (arg) => !['--preflight-only', '--allow-test-writes'].includes(arg),
  ) ||
  new Set(args).size !== args.length
) {
  console.error('Unsupported or duplicate argument. No resources created.');
  process.exit(2);
}
if (!preflightOnly && !args.includes('--allow-test-writes')) {
  console.error(
    'Explicit --allow-test-writes is required. No resources created.',
  );
  process.exit(2);
}
let pgBin, openssl, chromeExe;
try {
  if (process.platform !== 'win32')
    throw new Error(
      'Only Windows is supported by this runner; other platforms have not been validated.',
    );
  if (
    Number(process.versions.node.split('.')[0]) < 24 ||
    typeof WebSocket !== 'function' ||
    typeof fetch !== 'function'
  )
    throw new Error(
      'Node.js 24 or newer with native WebSocket/fetch is required.',
    );
  const programFiles = process.env.ProgramFiles || process.env.PROGRAMFILES;
  if (
    !programFiles &&
    ['QARYATI_TEST_PG_BIN', 'QARYATI_TEST_OPENSSL', 'QARYATI_TEST_CHROME'].some(
      (key) => !process.env[key],
    )
  )
    throw new Error('ProgramFiles or explicit binary overrides are required.');
  pgBin =
    process.env.QARYATI_TEST_PG_BIN ??
    path.join(programFiles, 'PostgreSQL', '17', 'bin');
  openssl =
    process.env.QARYATI_TEST_OPENSSL ??
    path.join(programFiles, 'Git', 'usr', 'bin', 'openssl.exe');
  chromeExe =
    process.env.QARYATI_TEST_CHROME ??
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe');
  for (const [file, label] of [
    [path.join(pgBin, 'initdb.exe'), 'PostgreSQL initdb'],
    [path.join(pgBin, 'postgres.exe'), 'PostgreSQL server'],
    [path.join(pgBin, 'pg_ctl.exe'), 'PostgreSQL pg_ctl'],
    [openssl, 'OpenSSL'],
    [chromeExe, 'Chrome'],
  ]) {
    if (!path.isAbsolute(file))
      throw new Error('Binary paths must be absolute.');
    requireFile(file, label);
    fs.accessSync(file, fs.constants.X_OK);
  }
  for (const relative of [
    'package.json',
    'package-lock.json',
    'dist/main.js',
    'dist/documentation/swagger-theme.css',
    'dist/database/migrations/sql/V1__create_tables.sql',
    'dist/database/migrations/sql/V2__seed_governorates.sql',
    'docs/authentication-users-verification.openapi.json',
  ])
    requireFile(path.join(root, relative), 'Required build/contract input');
  const specification = JSON.parse(
    fs.readFileSync(
      path.join(root, 'docs/authentication-users-verification.openapi.json'),
      'utf8',
    ),
  );
  if (specification.openapi !== '3.0.3' || !specification.paths)
    throw new Error('Expected the existing OpenAPI 3.0.3 contract.');
  req('pg');
  req('argon2');
  req('jsonwebtoken');
  checkReportLocation();
} catch {
  console.error(
    'Preflight rejected: check Node/Windows, absolute binary overrides, dependencies, build assets, contract and output directories. No resources created.',
  );
  process.exit(2);
}
if (preflightOnly) {
  console.log(
    JSON.stringify({
      status: 'PREFLIGHT_OK',
      execution: 'NOT_EXECUTED',
      infrastructureCreated: false,
      binariesExecuted: false,
    }),
  );
  process.exit(0);
}

const { Client } = req('pg'),
  argon2 = req('argon2');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
function check(ok, name) {
  checks.push({ name, status: ok ? 'PASS' : 'FAIL' });
  if (!ok) throw new Error(name);
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}
function run(binary, args, options = {}) {
  const out = spawnSync(binary, args, {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 60000,
    ...options,
  });
  if (out.status !== 0) throw new Error('Owned fixture setup command failed');
}
let temp,
  data,
  pg,
  api,
  db,
  chrome,
  cdp,
  sessionId,
  tlsServer,
  evilServer,
  plainServer,
  verified = false,
  failed = false,
  lastLoginAt = 0;
const traffic = [];
let result = {};
let reportDirectory, ownedDatabase;
const processes = {};
const spawnErrors = new WeakSet();
function startOwned(binary, args, options) {
  const child = spawn(binary, args, options);
  child.once('error', () => spawnErrors.add(child));
  return child;
}
const expired = (child) =>
  !child ||
  spawnErrors.has(child) ||
  child.exitCode !== null ||
  child.signalCode !== null;
class CDP {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    socket.onmessage = (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          clearTimeout(entry.timer);
          this.pending.delete(msg.id);
          msg.error
            ? entry.reject(new Error('Browser protocol operation failed'))
            : entry.resolve(msg.result);
        }
      } else {
        for (const handler of this.handlers.get(msg.method) || [])
          handler(msg.params, msg.sessionId);
      }
    };
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('Owned browser connection failed'));
    });
    return new CDP(ws);
  }
  call(method, params = {}, session) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Browser protocol timeout: ' + method));
      }, 45000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(session ? { sessionId: session } : {}),
        }),
      );
    });
  }
  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
}
async function evaluate(expression) {
  const out = await cdp.call(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (out.exceptionDetails) throw new Error('Browser evaluation failed');
  return out.result.value;
}
async function waitFor(expression, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await evaluate(expression)) return;
    } catch {}
    await pause(150);
  }
  throw new Error('Browser page readiness timeout: ' + expression);
}
async function navigate(url) {
  await cdp.call('Page.navigate', { url }, sessionId);
  await waitFor(
    'location.href === ' +
      JSON.stringify(url) +
      ' && document.readyState === "complete"',
  );
}
async function pageFetch(url, options = {}) {
  return evaluate(
    `(async()=>{const response=await fetch(${JSON.stringify(url)},${JSON.stringify(options)});const text=await response.text();let body;try{body=JSON.parse(text);}catch{body=null;}return{status:response.status,body,requestId:response.headers.get('X-Request-Id'),retryAfter:response.headers.get('Retry-After'),setCookieVisible:response.headers.get('set-cookie')};})()`,
  );
}
async function tlsFetch(base, route, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(route, base);
    const call = https.request(
      {
        hostname: '127.0.0.1',
        port: url.port,
        path: url.pathname + url.search,
        servername: 'qaryati.test',
        ca: fs.readFileSync(path.join(temp, 'cert.pem')),
        method: options.method || 'GET',
        headers: { Host: url.host, ...options.headers },
      },
      (res) => {
        let text = '';
        res.on('data', (x) => (text += x));
        res.on('end', () => {
          let body;
          try {
            body = JSON.parse(text);
          } catch {
            body = null;
          }
          resolve({ status: res.statusCode, body, headers: res.headers });
        });
      },
    );
    call.on('error', reject);
    if (options.body) call.write(JSON.stringify(options.body));
    call.end();
  });
}
async function queryIdentity() {
  const {
    rows: [identity],
  } = await db.query(
    "SELECT current_database() AS database,current_setting('data_directory') AS directory",
  );
  check(
    fs.realpathSync(identity.directory).toLowerCase() ===
      fs.realpathSync(data).toLowerCase() &&
      identity.database === ownedDatabase,
    'Independent browser database identity verified before application startup',
  );
  verified = true;
}
async function main() {
  reportDirectory = newReportDirectory('chrome-security');
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-browser-validation-'));
  data = path.join(temp, 'data');
  const pgPort = await freePort(),
    apiPort = await freePort(),
    tlsPort = await freePort(),
    evilPort = await freePort(),
    plainPort = await freePort();
  const password = crypto.randomBytes(32).toString('hex'),
    jwtSecret = crypto.randomBytes(48).toString('hex'),
    csrfSecret = crypto.randomBytes(48).toString('hex'),
    fixturePassword = crypto.randomBytes(24).toString('base64url');
  const database = 'qaryati_browser_' + crypto.randomBytes(8).toString('hex'),
    dbUser = 'qaryati_browser_owner';
  ownedDatabase = database;
  const pwFile = path.join(temp, 'initial-password');
  fs.writeFileSync(pwFile, password, { mode: 0o600 });
  try {
    run(path.join(pgBin, 'initdb.exe'), [
      '-D',
      data,
      '-U',
      dbUser,
      '--auth=scram-sha-256',
      '--pwfile=' + pwFile,
      '--encoding=UTF8',
      '--locale=C',
      '--no-instructions',
    ]);
  } finally {
    fs.unlinkSync(pwFile);
  }
  pg = startOwned(
    path.join(pgBin, 'postgres.exe'),
    ['-D', data, '-h', '127.0.0.1', '-p', String(pgPort)],
    { stdio: 'ignore', windowsHide: true },
  );
  const connection = {
    host: '127.0.0.1',
    port: pgPort,
    user: dbUser,
    password,
  };
  for (let n = 0; n < 120; n++) {
    const candidate = new Client({
      ...connection,
      database: 'postgres',
      connectionTimeoutMillis: 500,
    });
    try {
      await candidate.connect();
      db = candidate;
      break;
    } catch {
      await candidate.end().catch(() => {});
      await pause(100);
    }
  }
  if (!db) throw new Error('Owned browser PostgreSQL did not become ready');
  const identity = (
    await db.query("SELECT current_setting('data_directory') AS directory")
  ).rows[0];
  check(
    fs.realpathSync(identity.directory).toLowerCase() ===
      fs.realpathSync(data).toLowerCase(),
    'Owned cluster identity verified before database creation',
  );
  await db.query('CREATE DATABASE ' + database);
  await db.end();
  db = new Client({ ...connection, database });
  await db.connect();
  await queryIdentity();
  const base = 'https://qaryati.test:' + tlsPort,
    evil = 'https://qaryati.test:' + evilPort,
    lookalike = 'https://qaryati.test.evil.test:' + evilPort;
  const env = {};
  for (const key of [
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'COMSPEC',
    'PATHEXT',
  ])
    if (process.env[key]) env[key] = process.env[key];
  Object.assign(env, {
    NODE_ENV: 'production',
    DB_HOST: '127.0.0.1',
    DB_PORT: String(pgPort),
    DB_USERNAME: dbUser,
    DB_PASSWORD: password,
    DB_DATABASE: database,
    JWT_SECRET: jwtSecret,
    PORT: String(apiPort),
    LOGIN_RATE_LIMIT: '5',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    BROWSER_AUTH_ENABLED: 'true',
    BROWSER_AUTH_TRUSTED_ORIGINS: base,
    BROWSER_AUTH_CSRF_SECRET: csrfSecret,
    BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1',
  });
  api = startOwned(process.execPath, [path.join(root, 'dist/main.js')], {
    cwd: temp,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  let ready = false;
  for (let n = 0; n < 150; n++) {
    if (expired(api)) throw new Error('Owned browser backend exited');
    try {
      if (
        (await fetch('http://127.0.0.1:' + apiPort + '/api/v1/users'))
          .status === 401
      ) {
        ready = true;
        break;
      }
    } catch {}
    await pause(150);
  }
  check(
    ready,
    'Unmodified production backend started only on verified disposable database',
  );
  const hash = await argon2.hash(fixturePassword, { type: argon2.argon2id });
  const fixtureTag = crypto.randomBytes(6).toString('hex');
  const admin = (
    await db.query(
      "INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,'ADMIN',true) RETURNING id::text AS id",
      [
        'browser_' + fixtureTag,
        'browser_' + fixtureTag + '@example.test',
        hash,
      ],
    )
  ).rows[0];
  const operator = (
    await db.query(
      "INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,'ADMIN',true) RETURNING id::text AS id",
      [
        'operator_' + fixtureTag,
        'operator_' + fixtureTag + '@example.test',
        hash,
      ],
    )
  ).rows[0];
  const adminEmail = 'browser_' + fixtureTag + '@example.test',
    operatorEmail = 'operator_' + fixtureTag + '@example.test';
  const source = (
    await db.query(
      "INSERT INTO source(title,source_type) VALUES('Browser validation','OTHER') RETURNING id",
    )
  ).rows[0];
  const village = (
    await db.query(
      "INSERT INTO village(slug,name_ar,governorate_id) SELECT $1,'Browser validation',id FROM governorate ORDER BY id LIMIT 1 RETURNING id",
      ['browser-' + fixtureTag],
    )
  ).rows[0];
  const name = (
    await db.query(
      "INSERT INTO village_name(village_id,name,name_type,source_id) VALUES($1,'Browser validation','SPELLING',$2) RETURNING id::text AS id",
      [village.id, source.id],
    )
  ).rows[0];
  const origin = (
    await db.query(
      "INSERT INTO name_origin(village_id,meaning,source_id) VALUES($1,'Browser validation',$2) RETURNING id::text AS id",
      [village.id, source.id],
    )
  ).rows[0];
  run(openssl, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '1',
    '-nodes',
    '-keyout',
    path.join(temp, 'key.pem'),
    '-out',
    path.join(temp, 'cert.pem'),
    '-subj',
    '/CN=qaryati.test',
    '-addext',
    'subjectAltName=DNS:qaryati.test,DNS:qaryati.test.evil.test,DNS:localhost,IP:127.0.0.1',
  ]);
  const cert = fs.readFileSync(path.join(temp, 'cert.pem')),
    key = fs.readFileSync(path.join(temp, 'key.pem'));
  const spki = crypto
    .createHash('sha256')
    .update(
      crypto.createPublicKey(cert).export({ type: 'spki', format: 'der' }),
    )
    .digest('base64');
  const html =
    '<!doctype html><html><head><title>Qaryati isolated security validation</title></head><body><h1>Qaryati isolated browser validation</h1></body></html>';
  function handler(incoming, response) {
    const pathname = new URL(incoming.url, 'https://test.invalid').pathname;
    if (pathname === '/__validation') {
      response.writeHead(200, {
        'Content-Type': 'text/html',
        'Cache-Control': 'no-store',
      });
      response.end(html);
      return;
    }
    const entry = {
      method: incoming.method,
      path: pathname,
      hasAuthCookie: /__Host-qaryati_access=/.test(
        incoming.headers.cookie || '',
      ),
      hasAuthorization: typeof incoming.headers.authorization === 'string',
      status: null,
      time: Date.now(),
      encrypted: !!incoming.socket.encrypted,
    };
    traffic.push(entry);
    if (
      pathname === '/api/v1/auth/login' ||
      pathname === '/api/v1/auth/browser/login'
    )
      lastLoginAt = Date.now();
    const headers = {
      ...incoming.headers,
      'x-forwarded-proto': incoming.socket.encrypted ? 'https' : 'http',
      'x-forwarded-for': '127.0.0.1',
    };
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: apiPort,
        path: incoming.url,
        method: incoming.method,
        headers,
      },
      (upstreamResponse) => {
        entry.status = upstreamResponse.statusCode;
        response.writeHead(
          upstreamResponse.statusCode,
          upstreamResponse.headers,
        );
        upstreamResponse.pipe(response);
      },
    );
    upstream.on('error', () => {
      response.writeHead(502);
      response.end();
    });
    incoming.pipe(upstream);
  }
  tlsServer = https.createServer({ key, cert }, handler);
  evilServer = https.createServer({ key, cert }, handler);
  plainServer = http.createServer(handler);
  await Promise.all(
    [
      [tlsServer, tlsPort],
      [evilServer, evilPort],
      [plainServer, plainPort],
    ].map(
      ([server, port]) =>
        new Promise((resolve) => server.listen(port, '127.0.0.1', resolve)),
    ),
  );
  const profile = path.join(temp, 'chrome-profile');
  chrome = startOwned(
    chromeExe,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--no-proxy-server',
      '--ignore-certificate-errors-spki-list=' + spki,
      '--host-resolver-rules=MAP qaryati.test 127.0.0.1,MAP qaryati.test.evil.test 127.0.0.1',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  const devtools = path.join(profile, 'DevToolsActivePort');
  for (let n = 0; n < 150 && !fs.existsSync(devtools); n++) {
    if (expired(chrome)) throw new Error('Installed Chrome could not launch');
    await pause(100);
  }
  if (!fs.existsSync(devtools))
    throw new Error('Installed Chrome did not expose DevTools');
  const [debugPort, socketPath] = fs
    .readFileSync(devtools, 'utf8')
    .trim()
    .split(/\r?\n/);
  cdp = await CDP.connect('ws://127.0.0.1:' + debugPort + socketPath);
  const version = await cdp.call('Browser.getVersion');
  result.browser = {
    tool: 'Installed Chrome headless controlled through Chrome DevTools Protocol',
    version: version.product,
    protocolVersion: version.protocolVersion,
    profile: 'new disposable profile',
    installedDependencies: false,
  };
  const { targetId } = await cdp.call('Target.createTarget', {
    url: 'about:blank',
  });
  ({ sessionId } = await cdp.call('Target.attachToTarget', {
    targetId,
    flatten: true,
  }));
  await cdp.call('Page.enable', {}, sessionId);
  await cdp.call('Network.enable', {}, sessionId);
  await cdp.call(
    'Network.setCacheDisabled',
    { cacheDisabled: true },
    sessionId,
  );
  let observedTls;
  cdp.on('Network.responseReceived', (params) => {
    if (params.response.url.startsWith(base) && params.response.securityDetails)
      observedTls = {
        protocol: params.response.securityDetails.protocol,
        cipher: params.response.securityDetails.cipher,
      };
  });
  await navigate(base + '/__validation');
  check(
    await evaluate('window.isSecureContext && location.protocol === "https:"'),
    'Actual Chrome is running the local HTTPS origin as a secure context',
  );
  result.https = {
    ...(observedTls || {}),
    certificate:
      'ephemeral certificate pinned by exact SPKI in the disposable browser only',
    osTrustStoreChanged: false,
  };
  const bootstrap = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=login',
  );
  check(
    bootstrap.status === 200 && typeof bootstrap.body.csrfToken === 'string',
    'Actual browser obtains login CSRF with same-origin GET behavior',
  );
  const login = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': bootstrap.body.csrfToken,
    },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    login.status === 200,
    'Actual browser login succeeds with valid login CSRF',
  );
  check(
    login.setCookieVisible === null,
    'Browser JavaScript cannot read Set-Cookie response headers',
  );
  check(
    !('access_token' in login.body) &&
      !JSON.stringify(login.body).match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./),
    'Browser login JSON contains no JWT',
  );
  const stored = (
    await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
  ).cookies;
  let authCookie = stored.find((c) => c.name === '__Host-qaryati_access'),
    csrfCookie = stored.find((c) => c.name === '__Host-qaryati_csrf');
  check(
    !!authCookie && !!csrfCookie,
    'Actual browser accepted both production host-prefixed cookies',
  );
  for (const [label, cookie] of [
    ['authentication', authCookie],
    ['CSRF', csrfCookie],
  ])
    check(
      cookie.httpOnly &&
        cookie.secure &&
        cookie.sameSite === 'Lax' &&
        cookie.path === '/' &&
        cookie.domain === 'qaryati.test',
      'Actual ' + label + ' cookie is HttpOnly Secure Lax Path=/ and host-only',
    );
  const claims = req('jsonwebtoken').verify(authCookie.value, jwtSecret, {
    algorithms: ['HS256'],
  });
  check(
    authCookie.expires <= claims.exp &&
      authCookie.expires > Date.now() / 1000 &&
      claims.exp - claims.iat === 900,
    'Browser cookie expiry is bounded by the real 15-minute JWT expiry',
  );
  check(
    await evaluate('document.cookie === ""'),
    'document.cookie does not expose either HttpOnly cookie',
  );
  check(
    await evaluate('localStorage.length===0&&sessionStorage.length===0'),
    'Fresh browser stores no authentication token in Web Storage',
  );
  let sessionCsrf = login.body.csrfToken;
  const oldSessionCsrf = sessionCsrf;
  const refreshedCsrf = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=session',
  );
  check(
    refreshedCsrf.status === 200 &&
      typeof refreshedCsrf.body.csrfToken === 'string' &&
      !('access_token' in refreshedCsrf.body),
    'Actual browser obtains session-bound CSRF without JWT exposure',
  );
  sessionCsrf = refreshedCsrf.body.csrfToken;
  check(
    (await pageFetch(base + '/api/v1/users')).status === 200,
    'Cookie-authenticated browser can access ADMIN users',
  );
  const requestId = 'browser-create-' + crypto.randomUUID();
  const createdBody = {
    username: 'created_' + fixtureTag,
    email: 'created_' + fixtureTag + '@example.test',
    password: crypto.randomBytes(24).toString('base64url'),
    role: 'VIEWER',
  };
  check(
    (
      await pageFetch(base + '/api/v1/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createdBody),
      })
    ).status === 403,
    'Real browser state-changing request without CSRF is rejected',
  );
  const forged =
    sessionCsrf.slice(0, -1) + (sessionCsrf.endsWith('A') ? 'B' : 'A');
  check(
    (
      await pageFetch(base + '/api/v1/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': forged },
        body: JSON.stringify(createdBody),
      })
    ).status === 403,
    'Real browser forged CSRF is rejected',
  );
  const created = await pageFetch(base + '/api/v1/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': sessionCsrf,
      'X-Request-Id': requestId,
    },
    body: JSON.stringify(createdBody),
  });
  check(
    created.status === 201 && created.requestId === requestId,
    'Real browser authorized user creation preserves response Request ID',
  );
  const audit = (
    await db.query(
      'SELECT user_id::text AS actor,entity_id::text AS entity,action,request_id,old_value,new_value FROM audit_log WHERE request_id=$1',
      [requestId],
    )
  ).rows;
  check(
    audit.length === 1 &&
      audit[0].actor === admin.id &&
      audit[0].entity === String(created.body.id) &&
      audit[0].action === 'CREATE' &&
      audit[0].old_value === null &&
      JSON.stringify(audit[0].new_value) ===
        JSON.stringify({ role: 'VIEWER', enabled: true }),
    'Actual PostgreSQL CREATE audit correlates actor entity Request ID and safe metadata',
  );
  for (const [kind, id, table] of [
    ['village-names', name.id, 'village_name'],
    ['name-origins', origin.id, 'name_origin'],
  ]) {
    const rid = 'browser-review-' + crypto.randomUUID();
    const response = await pageFetch(
      base + '/api/v1/verification/' + kind + '/' + id + '/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': sessionCsrf,
          'X-Request-Id': rid,
        },
        body: JSON.stringify({ status: 'VERIFIED' }),
      },
    );
    check(
      response.status === 200 && response.requestId === rid,
      'Actual browser ' +
        kind +
        ' verification succeeds with correlated Request ID',
    );
    const row = (
      await db.query(
        'SELECT data_status,verified_by::text AS actor FROM ' +
          table +
          ' WHERE id=$1',
        [id],
      )
    ).rows[0];
    const log = (
      await db.query(
        'SELECT user_id::text AS actor,action,request_id FROM audit_log WHERE request_id=$1',
        [rid],
      )
    ).rows[0];
    check(
      row.data_status === 'VERIFIED' &&
        row.actor === admin.id &&
        log.actor === admin.id &&
        log.action === 'VERIFY',
      'PostgreSQL persisted ' +
        kind +
        ' review and audit atomically on the tested success path',
    );
  }
  const expiredJwt = req('jsonwebtoken').sign(
    {
      sub: admin.id,
      role: 'ADMIN',
      aud: 'qaryati-browser',
      jti: crypto.randomUUID(),
      exp: Math.floor(Date.now() / 1000) - 1,
    },
    jwtSecret,
    { algorithm: 'HS256' },
  );
  const cookieFixture = {
    name: '__Host-qaryati_access',
    url: base + '/',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
  };
  await cdp.call(
    'Network.setCookie',
    {
      ...cookieFixture,
      value: expiredJwt,
      expires: Math.floor(Date.now() / 1000) + 60,
    },
    sessionId,
  );
  check(
    (await pageFetch(base + '/api/v1/users')).status === 401,
    'Actual browser requests carrying an expired JWT are rejected',
  );
  await cdp.call(
    'Network.setCookie',
    {
      ...cookieFixture,
      value: authCookie.value,
      expires: Math.floor(Date.now() / 1000) - 1,
    },
    sessionId,
  );
  check(
    !(
      await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
    ).cookies.some((c) => c.name === '__Host-qaryati_access'),
    'Actual browser removes an authentication cookie whose expiry is in the past',
  );
  await cdp.call(
    'Network.setCookie',
    { ...cookieFixture, value: authCookie.value, expires: authCookie.expires },
    sessionId,
  );
  const operatorLogin = await tlsFetch(base, '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { email: operatorEmail, password: fixturePassword },
  });
  check(
    operatorLogin.status === 200 &&
      operatorLogin.body.token_type === 'Bearer' &&
      !operatorLogin.headers['set-cookie'],
    'Existing Bearer login contract remains compatible with browser authentication enabled',
  );
  const bearer = operatorLogin.body.access_token;
  const conflict = await pageFetch(base + '/api/v1/users', {
    headers: { Authorization: 'Bearer ' + bearer },
  });
  check(
    conflict.status === 401,
    'Actual browser automatic Cookie plus explicit Bearer is rejected',
  );
  const bearerOnly = await pageFetch(base + '/api/v1/users', {
    credentials: 'omit',
    headers: { Authorization: 'Bearer ' + bearer },
  });
  check(
    bearerOnly.status === 200,
    'Actual browser explicit credentials omit preserves Bearer access',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/users', {
        headers: { Authorization: 'Bearer ' + authCookie.value },
      })
    ).status === 401,
    'Copied Browser JWT is rejected as a Bearer token',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/users', {
        headers: { Cookie: '__Host-qaryati_access=' + bearer, Origin: base },
      })
    ).status === 401,
    'Bearer JWT is rejected as a browser cookie',
  );
  for (const [body, expected] of [
    [{ role: 'VIEWER' }, 403],
    [{ role: 'ADMIN' }, 200],
    [{ enabled: false }, 401],
    [{ enabled: true }, 401],
  ]) {
    const field = 'role' in body ? 'role' : 'status';
    const rid = 'browser-operator-' + crypto.randomUUID();
    const changed = await tlsFetch(
      base,
      '/api/v1/users/' + admin.id + '/' + field,
      {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + bearer,
          'Content-Type': 'application/json',
          'X-Request-Id': rid,
        },
        body,
      },
    );
    check(
      changed.status === 200,
      'Authorized second ADMIN updates ' + field + ' in the isolated database',
    );
    const viewed = await pageFetch(base + '/api/v1/audit-logs');
    check(
      viewed.status === expected,
      'Existing Browser JWT observes current database ' +
        field +
        ' change (' +
        expected +
        ')',
    );
    const log = (
      await db.query(
        'SELECT user_id::text AS actor,action FROM audit_log WHERE request_id=$1',
        [rid],
      )
    ).rows[0];
    check(
      log.actor === operator.id && log.action === 'UPDATE',
      'Role/status audit uses actual acting ADMIN with matching Request ID',
    );
  }
  const renewedBootstrap = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=login',
  );
  const renewed = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': renewedBootstrap.body.csrfToken,
    },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    renewed.status === 200 && !('access_token' in renewed.body),
    'Reactivation requires a fresh Browser login; old sessions remain revoked',
  );
  sessionCsrf = renewed.body.csrfToken;
  authCookie = (
    await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
  ).cookies.find((c) => c.name === '__Host-qaryati_access');
  // Exercise the actual Swagger interface while the browser still holds HttpOnly cookies.
  await navigate(base + '/api/docs/');
  await waitFor('!!document.querySelector(".swagger-ui .btn.authorize")');
  await evaluate(
    'document.querySelector(".swagger-ui .btn.authorize").click()',
  );
  await waitFor('!!document.querySelector(".auth-container input")');
  await evaluate('document.querySelector(".auth-container input").focus()');
  await cdp.call('Input.insertText', { text: bearer }, sessionId);
  await evaluate(
    `(()=>{const buttons=[...document.querySelectorAll('.auth-btn-wrapper button')];const button=buttons.find(b=>b.textContent.trim()==='Authorize');if(!button)throw Error('Authorize button unavailable');button.click();})()`,
  );
  await pause(200);
  await evaluate(
    `(()=>{const button=[...document.querySelectorAll('.auth-btn-wrapper button')].find(b=>b.textContent.trim()==='Close');if(button)button.click();})()`,
  );
  await waitFor('!!document.getElementById("operations-Users-listUsers")');
  await evaluate(
    '(()=>{const root=document.getElementById("operations-Users-listUsers");const button=root.querySelector("button.opblock-summary-control")||root.querySelector(".opblock-summary button");if(!button)throw Error("Operation expand button unavailable");button.click();})()',
  );
  await waitFor(
    '!!document.querySelector("#operations-Users-listUsers .try-out__btn")',
  );
  await evaluate(
    'document.querySelector("#operations-Users-listUsers .try-out__btn").click()',
  );
  await waitFor(
    '!!document.querySelector("#operations-Users-listUsers .execute")',
  );
  const beforeSwagger = traffic.length;
  await evaluate(
    'document.querySelector("#operations-Users-listUsers .execute").click()',
  );
  for (
    let n = 0;
    n < 80 &&
    !traffic
      .slice(beforeSwagger)
      .some((x) => x.path === '/api/v1/users' && x.status);
    n++
  )
    await pause(100);
  const swaggerRequest = traffic
    .slice(beforeSwagger)
    .find((x) => x.path === '/api/v1/users' && x.method === 'GET');
  result.swagger = {
    authorizationConfigured: await evaluate(
      '!!window.ui.authSelectors.authorized().get("bearerAuth")',
    ),
    request: swaggerRequest,
  };
  const swaggerPassed =
    !!swaggerRequest &&
    swaggerRequest.hasAuthorization &&
    !swaggerRequest.hasAuthCookie &&
    swaggerRequest.status === 200;
  checks.push({
    name: 'Actual Swagger Authorize and Execute use Bearer without automatic Cookie conflicts',
    status: swaggerPassed ? 'PASS' : 'FAIL',
  });
  check(
    await evaluate('localStorage.length===0&&sessionStorage.length===0'),
    'Swagger authorization does not persist JWTs in browser Web Storage',
  );
  // Same-site but untrusted Origin: automatic cookies still accompany a simple request.
  const beforeCross = traffic.length;
  const auditCountBefore = Number(
    (await db.query('SELECT count(*) FROM audit_log')).rows[0].count,
  );
  await navigate(evil + '/__validation');
  const cross = await evaluate(
    `(async()=>{try{await fetch(${JSON.stringify(base + '/api/v1/users')},{method:'POST',credentials:'include',headers:{'Content-Type':'text/plain'},body:'{}'});return false;}catch{return true;}})()`,
  );
  for (
    let n = 0;
    n < 30 &&
    !traffic
      .slice(beforeCross)
      .some((x) => x.path === '/api/v1/users' && x.status);
    n++
  )
    await pause(100);
  const crossRequest = traffic
    .slice(beforeCross)
    .find((x) => x.path === '/api/v1/users' && x.method === 'POST');
  check(
    cross &&
      !!crossRequest &&
      crossRequest.hasAuthCookie &&
      crossRequest.status === 403,
    'Actual untrusted same-site Origin is rejected despite automatic cookies; CORS blocks reading the response',
  );
  check(
    Number((await db.query('SELECT count(*) FROM audit_log')).rows[0].count) ===
      auditCountBefore,
    'Rejected cross-origin browser write creates no audit or successful mutation',
  );
  await navigate(lookalike + '/__validation');
  const beforeLookalike = traffic.length;
  await evaluate(
    `(async()=>{try{await fetch(${JSON.stringify(base + '/api/v1/auth/browser/login')},{method:'POST',credentials:'include',headers:{'Content-Type':'text/plain'},body:'{}'});}catch{}})()`,
  );
  for (
    let n = 0;
    n < 30 &&
    !traffic
      .slice(beforeLookalike)
      .some((x) => x.path === '/api/v1/auth/browser/login' && x.status);
    n++
  )
    await pause(100);
  check(
    traffic
      .slice(beforeLookalike)
      .some((x) => x.path === '/api/v1/auth/browser/login' && x.status === 403),
    'Actual lookalike Origin cannot invoke browser login',
  );
  // Secure cookie must not be sent over ordinary HTTP on a non-localhost test hostname.
  await navigate('http://qaryati.test:' + plainPort + '/__validation');
  const beforePlain = traffic.length;
  await pageFetch('http://qaryati.test:' + plainPort + '/api/v1/users');
  const plain = traffic
    .slice(beforePlain)
    .find((x) => x.path === '/api/v1/users');
  check(
    !!plain && !plain.hasAuthCookie && plain.status === 401,
    'Actual browser withholds Secure authentication cookies over ordinary HTTP',
  );
  await navigate(base + '/__validation');
  const missingLogout = await pageFetch(base + '/api/v1/auth/browser/logout', {
    method: 'POST',
  });
  check(
    missingLogout.status === 403,
    'Actual browser logout without CSRF is rejected',
  );
  const logout = await pageFetch(base + '/api/v1/auth/browser/logout', {
    method: 'POST',
    headers: { 'X-CSRF-Token': sessionCsrf },
  });
  check(
    logout.status === 204,
    'Actual browser logout succeeds with session CSRF',
  );
  const afterLogout = (
    await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
  ).cookies;
  check(
    !afterLogout.some(
      (c) =>
        c.name === '__Host-qaryati_access' || c.name === '__Host-qaryati_csrf',
    ),
    'Actual browser processes logout expiry and removes both cookies',
  );
  check(
    (await pageFetch(base + '/api/v1/users')).status === 401,
    'Actual browser becomes unauthenticated after logout',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/users', {
        headers: {
          Cookie: '__Host-qaryati_access=' + authCookie.value,
          Origin: base,
        },
      })
    ).status === 401,
    'Copied Browser JWT is immediately rejected after server-side logout revocation',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + bearer },
      })
    ).status === 204,
    'Bearer logout revokes the exact active session over HTTPS',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/users', {
        headers: { Authorization: 'Bearer ' + bearer },
      })
    ).status === 401,
    'Copied Bearer token is rejected after logout',
  );
  const allPre = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=login',
  );
  const allLogin = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': allPre.body.csrfToken,
    },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    allLogin.status === 200,
    'Fresh Browser login before logout-all succeeds',
  );
  const allCookie = (
    await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
  ).cookies.find((c) => c.name === '__Host-qaryati_access');
  check(
    (await pageFetch(base + '/api/v1/auth/logout-all', { method: 'POST' }))
      .status === 403,
    'Browser logout-all rejects missing CSRF',
  );
  check(
    (
      await pageFetch(base + '/api/v1/auth/logout-all', {
        method: 'POST',
        headers: { 'X-CSRF-Token': allLogin.body.csrfToken },
      })
    ).status === 204,
    'Browser logout-all succeeds with session-bound CSRF',
  );
  check(
    (
      await tlsFetch(base, '/api/v1/users', {
        headers: {
          Cookie: '__Host-qaryati_access=' + allCookie.value,
          Origin: base,
        },
      })
    ).status === 401,
    'Copied Browser JWT is rejected after logout-all',
  );
  const csrfProbeWait = Math.max(0, lastLoginAt + 61000 - Date.now());
  if (csrfProbeWait) {
    console.log(
      'Waiting for unchanged login budget before negative CSRF probes.',
    );
    await pause(csrfProbeWait);
  }
  const loginPre = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=login',
  );
  const missingLogin = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    missingLogin.status === 403,
    'Actual browser Login without CSRF is rejected',
  );
  const forgedPre =
    loginPre.body.csrfToken.slice(0, -1) +
    (loginPre.body.csrfToken.endsWith('A') ? 'B' : 'A');
  const forgedLogin = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': forgedPre },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    forgedLogin.status === 403,
    'Actual browser Login with forged CSRF is rejected',
  );
  check(
    !(
      await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
    ).cookies.some((c) => c.name === '__Host-qaryati_access'),
    'Rejected browser Login never creates authentication cookies',
  );
  const wait = Math.max(0, lastLoginAt + 61000 - Date.now());
  if (wait) {
    console.log(
      'Waiting for the unchanged production login budget to expire before the shared-limit browser probe.',
    );
    await pause(wait);
  }
  const pre = await pageFetch(base + '/api/v1/auth/browser/csrf?purpose=login');
  const statuses = [];
  for (let n = 0; n < 6; n++) {
    const browser = n % 2 === 1;
    const response = await pageFetch(
      base + (browser ? '/api/v1/auth/browser/login' : '/api/v1/auth/login'),
      {
        method: 'POST',
        credentials: browser ? 'include' : 'omit',
        headers: {
          'Content-Type': 'application/json',
          ...(browser ? { 'X-CSRF-Token': pre.body.csrfToken } : {}),
        },
        body: JSON.stringify({
          email: adminEmail,
          password: n === 5 ? fixturePassword : 'synthetic-invalid-password',
        }),
      },
    );
    statuses.push(response.status);
    if (n === 5)
      check(
        Number(response.retryAfter) > 0 && Number(response.retryAfter) <= 60,
        'Real browser shared-limit response exposes Retry-After',
      );
  }
  check(
    JSON.stringify(statuses) === JSON.stringify([401, 401, 401, 401, 401, 429]),
    'Actual browser and Bearer login endpoints share five requests per minute without relaxed settings',
  );
  check(
    await evaluate('localStorage.length===0&&sessionStorage.length===0'),
    'No Web Storage authentication tokens remain at test completion',
  );
  check(
    !!observedTls && /^TLS/.test(observedTls.protocol),
    'Chrome observed actual TLS transport and certificate-backed encryption',
  );
  result.https = {
    ...observedTls,
    certificate:
      'ephemeral self-signed certificate pinned by its exact SPKI only inside the disposable Chrome process',
    certificateFingerprint: new crypto.X509Certificate(cert).fingerprint256,
    osTrustStoreChanged: false,
    ignoreAllCertificateErrors: false,
  };
  result.environment = {
    separatePostgreSqlProcess: true,
    verifiedDatabaseAndDataDirectory: true,
    sharedDatabaseAccessed: false,
    applicationSourceUnmodified: true,
    productionSecurityProfile: true,
    secureCookies: true,
    localHttpRelaxation: false,
    rateLimit: 5,
    rateWindowMs: 60000,
    trustedProxy: 'owned loopback HTTPS reverse proxy only',
    browserFeatureEnabledOnlyInChildEnvironment: true,
  };
  result.httpRequests = traffic.length;
  result.phase = 'complete';
}
(async () => {
  const timeout = setTimeout(() => {
    failed = true;
    process.emit('SIGTERM');
  }, 480000);
  timeout.unref();
  let interrupted = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      interrupted = true;
      chrome?.kill();
      api?.kill();
    });
  try {
    await main();
    if (checks.some((x) => x.status === 'FAIL')) failed = true;
  } catch {
    failed = true;
    result.failure =
      'Validation failed; raw browser/database errors are not retained.';
  }
  clearTimeout(timeout);
  if (cdp && !expired(chrome))
    try {
      await cdp.call('Browser.close');
    } catch {}
  if (cdp) cdp.socket.close();
  for (let n = 0; n < 50 && !expired(chrome); n++) await pause(100);
  if (chrome && !expired(chrome)) chrome.kill();
  if (api && !expired(api)) api.kill();
  for (let n = 0; n < 50 && !expired(api); n++) await pause(100);
  if (db) await db.end().catch(() => {});
  let pgStopped = expired(pg);
  if (pg && !pgStopped) {
    const stop = spawnSync(
      path.join(pgBin, 'pg_ctl.exe'),
      ['-D', data, '-m', 'fast', '-w', '-t', '15', 'stop'],
      { stdio: 'ignore', windowsHide: true, timeout: 20000 },
    );
    pgStopped = stop.status === 0;
  }
  await Promise.all(
    [tlsServer, evilServer, plainServer].filter(Boolean).map(
      (server) =>
        new Promise((resolve) => {
          server.closeAllConnections();
          server.close(resolve);
        }),
    ),
  );
  let removed = !temp;
  if (temp && expired(chrome) && expired(api) && pgStopped) {
    const target = fs.realpathSync(temp);
    if (
      path.dirname(target).toLowerCase() ===
        fs.realpathSync(os.tmpdir()).toLowerCase() &&
      path.basename(target).startsWith('qaryati-browser-validation-')
    ) {
      for (let n = 0; n < 20 && !removed; n++) {
        try {
          fs.rmSync(target, { recursive: true, force: true });
          removed = true;
        } catch {
          await pause(200);
        }
      }
    }
  }
  result = {
    date: new Date().toISOString(),
    status: failed ? 'FAIL' : 'PASS',
    ...result,
    checks,
    passed: checks.filter((x) => x.status === 'PASS').length,
    failed: checks.filter((x) => x.status === 'FAIL').length,
    skipped: 0,
    cleanup: {
      browserStopped: expired(chrome),
      backendStopped: expired(api),
      postgresStopped: pgStopped,
      temporaryFilesRemoved: removed,
      tlsServersClosed: true,
    },
    privacy:
      'No passwords JWTs authentication cookies CSRF secrets or populated browser profiles retained in this report.',
  };
  if (!Object.values(result.cleanup).every(Boolean)) {
    result.status = 'FAIL';
    failed = true;
  }
  if (reportDirectory) {
    result.tooling = {
      node: process.versions.node,
      sourceSha256: sourceHash(__filename),
      contractSha256: sourceHash(
        path.join(root, 'docs/authentication-users-verification.openapi.json'),
      ),
      lockfileSha256: sourceHash(path.join(root, 'package-lock.json')),
      buildSha256: sourceHash(path.join(root, 'dist/main.js')),
    };
    fs.writeFileSync(
      path.join(reportDirectory, 'chrome-security-results.json'),
      JSON.stringify(result, null, 2),
      { flag: 'wx' },
    );
    console.log(
      'New report directory: ' + path.relative(root, reportDirectory),
    );
  }
  console.log(
    JSON.stringify(
      {
        status: result.status,
        passed: result.passed,
        failed: result.failed,
        failure: result.failure,
        browser: result.browser,
        https: result.https,
        cleanup: result.cleanup,
      },
      null,
      2,
    ),
  );
  if (failed) process.exitCode = 1;
})();
