const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  net = require('node:net'),
  http = require('node:http'),
  https = require('node:https'),
  crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..'),
  req = createRequire(path.join(root, 'package.json'));
const { Client } = req('pg'),
  argon2 = req('argon2');
const pgBin =
    process.env.QARYATI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin',
  openssl =
    process.env.QARYATI_TEST_OPENSSL ||
    'C:/Program Files/Git/usr/bin/openssl.exe',
  chromeExe =
    process.env.QARYATI_TEST_CHROME ||
    'C:/Program Files/Google/Chrome/Application/chrome.exe';
let reportOutput;
// Report output helpers: filesystem-only; no infrastructure or credentials.
function createReportOutput(kind, filename) {
  const parent = path.join(root, '.tmp', 'validation');
  for (const directory of [path.dirname(parent), parent]) {
    try {
      fs.mkdirSync(directory, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error(
        'Report output requires ordinary repository directories.',
      );
  }
  if (
    fs.realpathSync(parent) !==
    path.join(fs.realpathSync(root), '.tmp', 'validation')
  )
    throw new Error('Report output escaped the repository.');
  const directory = path.join(parent, kind + '-' + crypto.randomUUID());
  // No recursive creation/reuse: even a UUID collision must fail closed.
  fs.mkdirSync(directory, { mode: 0o700 });
  return Object.freeze({ directory, file: path.join(directory, filename) });
}
function writeReportOutput(output, result) {
  if (
    fs.lstatSync(output.directory).isSymbolicLink() ||
    fs.realpathSync(output.directory) !==
      path.join(
        fs.realpathSync(root),
        '.tmp',
        'validation',
        path.basename(output.directory),
      )
  )
    throw new Error('Report directory changed or escaped the repository.');
  const data = JSON.stringify(result, null, 2) + '\n';
  // Never truncate an existing report, including a symlink or a failed run.
  const descriptor = fs.openSync(output.file, 'wx', 0o600);
  try {
    fs.writeFileSync(descriptor, data);
  } catch (error) {
    fs.closeSync(descriptor);
    // Only the file exclusively created by this call may be removed.
    fs.unlinkSync(output.file);
    throw error;
  }
  fs.closeSync(descriptor);
}
// End report output helpers.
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
const processes = {};
const expired = (child) =>
  !child || child.exitCode !== null || child.signalCode !== null;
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
    `(async()=>{const response=await fetch(${JSON.stringify(url)},${JSON.stringify(options)});const text=await response.text();let body;try{body=JSON.parse(text);}catch{body=null;}return{status:response.status,body,cacheControl:response.headers.get('Cache-Control'),pragma:response.headers.get('Pragma'),requestId:response.headers.get('X-Request-Id'),retryAfter:response.headers.get('Retry-After'),setCookieVisible:response.headers.get('set-cookie')};})()`,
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
      identity.database.startsWith('qaryati_browser_'),
    'Independent browser database identity verified before application startup',
  );
  verified = true;
}
async function main() {
  if (process.env.QARYATI_CACHE_REPORT !== undefined)
    throw new Error(
      'QARYATI_CACHE_REPORT is no longer supported; reports use an exclusive ignored run directory.',
    );
  reportOutput = createReportOutput(
    'chrome-cache',
    'chrome-cache-results.json',
  );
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
  pg = spawn(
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
  api = spawn(process.execPath, [path.join(root, 'dist/main.js')], {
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
    if (pathname === '/__cache_probe') {
      entry.status = 200;
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=600',
      });
      response.end(JSON.stringify({ probe: 'public cache control' }));
      return;
    }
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
  chrome = spawn(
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
    { cacheDisabled: false },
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

  const responses = [];
  const servedFromCache = new Set();
  cdp.on('Network.requestServedFromCache', (p) =>
    servedFromCache.add(p.requestId),
  );
  cdp.on('Network.responseReceived', (p) => {
    if (p.response.url.startsWith(base))
      responses.push({
        id: p.requestId,
        path: new URL(p.response.url).pathname,
        status: p.response.status,
        fromDiskCache: !!p.response.fromDiskCache,
        fromServiceWorker: !!p.response.fromServiceWorker,
      });
  });
  const hits = (route) =>
    traffic.filter((entry) => entry.path === route).length;
  function policy(response, label) {
    check(
      response.cacheControl === 'no-store' && response.pragma === 'no-cache',
      label + ' preserves no-store and legacy Pragma headers',
    );
  }
  // A cacheable public fixture proves that Chrome HTTP caching is really active.
  const beforeProbe = hits('/__cache_probe');
  check(
    (await pageFetch(base + '/__cache_probe')).status === 200,
    'Public cache-control fixture reaches the HTTPS origin',
  );
  check(
    (
      await pageFetch(base + '/__cache_probe', {
        cache: 'only-if-cached',
        mode: 'same-origin',
      })
    ).status === 200,
    'Chrome can retrieve the positive-control response from HTTP cache',
  );
  check(
    hits('/__cache_probe') === beforeProbe + 1,
    'Positive-control cache hit does not reach the HTTPS origin twice',
  );
  const bootstrap = await pageFetch(
    base + '/api/v1/auth/browser/csrf?purpose=login',
  );
  check(bootstrap.status === 200, 'Real HTTPS browser CSRF bootstrap succeeds');
  policy(bootstrap, 'CSRF bootstrap');
  const login = await pageFetch(base + '/api/v1/auth/browser/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': bootstrap.body.csrfToken,
    },
    body: JSON.stringify({ email: adminEmail, password: fixturePassword }),
  });
  check(
    login.status === 200 && !('access_token' in login.body),
    'Real browser login succeeds without exposing JWT in JSON',
  );
  policy(login, 'Browser login');
  const cookies = (
    await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
  ).cookies;
  check(
    ['__Host-qaryati_access', '__Host-qaryati_csrf'].every((name) =>
      cookies.some(
        (c) =>
          c.name === name &&
          c.httpOnly &&
          c.secure &&
          c.sameSite === 'Lax' &&
          c.path === '/' &&
          c.domain === 'qaryati.test',
      ),
    ),
    'Authentication and CSRF cookies retain HttpOnly Secure SameSite=Lax Path=/ and host-only attributes',
  );
  const sessionCsrf = login.body.csrfToken;
  const verified = await pageFetch(
    base + '/api/v1/verification/village-names/' + name.id + '/status',
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': sessionCsrf,
      },
      body: JSON.stringify({ status: 'VERIFIED' }),
    },
  );
  check(
    verified.status === 200,
    'A real isolated verification decision remains successful',
  );
  policy(verified, 'Verification success');
  const badDate = await pageFetch(
    base + '/api/v1/audit-logs?from=2026-11-20T00:00:00%2B16:00',
  );
  check(
    badDate.status === 400 && badDate.body.code === 'VALIDATION_ERROR',
    'Audit date validation remains HTTP 400',
  );
  policy(badDate, 'Audit validation error');
  const denied = await pageFetch(base + '/api/v1/auth/browser/logout', {
    method: 'POST',
  });
  check(denied.status === 403, 'Browser logout still rejects missing CSRF');
  policy(denied, 'CSRF rejection');
  for (const route of ['/api/v1/users', '/api/v1/audit-logs']) {
    const before = hits(route);
    const a = await pageFetch(base + route),
      b = await pageFetch(base + route);
    check(
      a.status === 200 && b.status === 200,
      route + ' is accessible before logout',
    );
    policy(b, route + ' success');
    check(
      hits(route) === before + 2 && a.requestId !== b.requestId,
      route + ' repeats reach the backend instead of HTTP cache',
    );
  }
  const logout = await pageFetch(base + '/api/v1/auth/browser/logout', {
    method: 'POST',
    headers: { 'X-CSRF-Token': sessionCsrf },
  });
  check(logout.status === 204, 'Real browser logout keeps HTTP 204');
  policy(logout, 'Browser logout');
  check(
    !(
      await cdp.call('Network.getCookies', { urls: [base] }, sessionId)
    ).cookies.some((c) =>
      ['__Host-qaryati_access', '__Host-qaryati_csrf'].includes(c.name),
    ),
    'Logout removes both browser cookies',
  );
  for (const route of ['/api/v1/users', '/api/v1/audit-logs']) {
    const before = hits(route);
    const normal = await pageFetch(base + route),
      forced = await pageFetch(base + route, { cache: 'force-cache' });
    check(
      normal.status === 401 && forced.status === 401,
      route + ' returns 401 after logout even with force-cache',
    );
    policy(forced, route + ' unauthenticated error');
    check(
      hits(route) === before + 2 && normal.requestId !== forced.requestId,
      route +
        ' after-logout requests reach the backend and cannot reuse the old authorized response',
    );
    const beforeCacheOnly = hits(route);
    const cacheOnly = await evaluate(
      `(async()=>{try{const r=await fetch(${JSON.stringify(base + route)},{cache:'only-if-cached',mode:'same-origin'});return{status:r.status};}catch{return{miss:true};}})()`,
    );
    check(
      (cacheOnly.status === 504 || cacheOnly.miss === true) &&
        hits(route) === beforeCacheOnly,
      route + ' has no retained HTTP-cache representation in cache-only mode',
    );
  }
  const bearer = await tlsFetch(base, '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { email: operatorEmail, password: fixturePassword },
  });
  check(
    bearer.status === 200 && bearer.headers['cache-control'] === 'no-store',
    'Trusted API Bearer login remains compatible and non-storable',
  );
  const bearerRead = await pageFetch(base + '/api/v1/users', {
    credentials: 'omit',
    headers: { Authorization: 'Bearer ' + bearer.body.access_token },
  });
  check(
    bearerRead.status === 200,
    'Explicit Bearer access still works after browser logout',
  );
  policy(bearerRead, 'Bearer user read');
  await pause(150);
  const sensitive = responses.filter((r) =>
    /^\/api\/v1\/(?:auth|users|verification|audit-logs)(?:\/|$)/.test(r.path),
  );
  check(
    sensitive.length > 0 &&
      sensitive.every(
        (r) =>
          !r.fromDiskCache &&
          !r.fromServiceWorker &&
          !servedFromCache.has(r.id),
      ),
    'CDP confirms sensitive responses were not served by HTTP cache or service workers',
  );
  check(
    await evaluate('localStorage.length===0&&sessionStorage.length===0'),
    'No authentication token was persisted in browser Web Storage',
  );
  check(
    !!observedTls && /^TLS/.test(observedTls.protocol),
    'Chrome used actual local HTTPS',
  );
  result.https = {
    ...observedTls,
    certificate:
      'ephemeral certificate accepted only by its SPKI pin in the disposable Chrome process',
    osTrustStoreChanged: false,
  };
  result.environment = {
    verifiedDisposableDatabase: true,
    sharedDatabaseAccessed: false,
    productionBrowserSecurityProfile: true,
    defaultLoginLimit: 5,
    browserFeatureEnabledOnlyInChildProcess: true,
  };
  result.httpCache = {
    enabled: true,
    positiveControlPassed: true,
    sensitiveResponsesObserved: sensitive.length,
    afterLogoutDefaultAndForceCache: '401 from backend',
    cacheOnly: 'miss',
    bfcacheTested: false,
    limits:
      'No frontend DOM/state restoration, production CDN or other-browser certification.',
  };
  result.phase = 'complete';
}

void (async () => {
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
  } catch (error) {
    failed = true;
    try {
      result.diagnostics = await evaluate(
        '({location:location.href,title:document.title,buttons:[...document.querySelectorAll("button")].map(b=>b.textContent.trim()).slice(0,35),operations:[...document.querySelectorAll("[id^=operations-]")].map(e=>({id:e.id,classes:e.className}))})',
      );
    } catch {}
    result.failure = String(error.message)
      .replace(/[^A-Za-z0-9 _:/().,-]/g, '?')
      .slice(0, 240);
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
  if (reportOutput) {
    try {
      writeReportOutput(reportOutput, result);
      console.log('New report: ' + path.relative(root, reportOutput.file));
    } catch {
      result.status = 'FAIL';
      failed = true;
      console.error(
        'Report could not be saved exclusively; cleanup has already run.',
      );
    }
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
