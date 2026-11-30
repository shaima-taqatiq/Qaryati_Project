const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const source = fs
  .readFileSync(
    path.join(root, 'frontend/integration/authenticated-users.k6.js'),
    'utf8',
  )
  .replace(/^import .+;\r?\n/gm, '')
  .replace(/^export /gm, '');
function fixture(overrides = {}) {
  const calls = [],
    samples = [];
  class Metric {
    constructor(name) {
      this.name = name;
    }
    add(value) {
      samples.push([this.name, value]);
    }
  }
  const response = (status, body) => ({
    status,
    timings: { duration: 1 },
    json: (key) => (key ? body[key] : body),
  });
  const env = {
    QARYATI_K6_OWNED: 'true',
    QARYATI_K6_BASE: 'http://127.0.0.1:49152',
    QARYATI_K6_DATABASE: 'qaryati_isolated_' + 'a'.repeat(20),
    QARYATI_K6_EMAIL: 'unit@example.test',
    QARYATI_K6_PASSWORD: 'UnitFixtureNotAnAccount',
    QARYATI_K6_TAG: 'b'.repeat(20),
    ...overrides,
  };
  const sandbox = {
    __ENV: env,
    __VU: 1,
    __ITER: 0,
    Trend: Metric,
    Rate: Metric,
    Counter: Metric,
    fail: (message) => {
      throw new Error(message);
    },
    check: (r, rules) => Object.values(rules).every((rule) => rule(r)),
    http: {
      get: (...args) => {
        calls.push(['GET', ...args]);
        return response(200, { content: [] });
      },
      post: (...args) => {
        calls.push(['POST', ...args]);
        return args[0].endsWith('/login')
          ? response(200, { access_token: 'unit-only-token' })
          : args[0].endsWith('/logout')
            ? response(204, {})
            : response(201, { id: '9007199254740993' });
      },
      patch: (...args) => {
        calls.push(['PATCH', ...args]);
        return response(200, {});
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  sandbox.options = vm.runInContext('options', sandbox);
  return { sandbox, calls, samples };
}
for (const [name, overrides] of [
  ['missing opt-in', { QARYATI_K6_OWNED: '' }],
  ['external URL', { QARYATI_K6_BASE: 'https://example.com' }],
  ['original database', { QARYATI_K6_DATABASE: 'qaryati' }],
  ['missing credential', { QARYATI_K6_PASSWORD: '' }],
])
  void test('k6 fixture contract rejects ' + name, () =>
    assert.throws(() => fixture(overrides), /owned integration runner/),
  );
void test('k6 contract uses existing Bearer response and preserves exact ID for real create/update paths', () => {
  const { sandbox, calls, samples } = fixture();
  const state = sandbox.setup();
  sandbox.readUsers(state);
  sandbox.writeUsers(state);
  sandbox.teardown(state);
  assert.equal(calls.filter((x) => x[1].endsWith('/auth/login')).length, 1);
  const update = calls.find((x) => x[0] === 'PATCH');
  assert.ok(update[1].endsWith('/users/9007199254740993/status'));
  assert.equal(JSON.parse(update[2]).enabled, false);
  assert.equal(update[3].headers.Authorization, 'Bearer unit-only-token');
  assert.equal(
    samples.filter((x) => x[0] === 'successful_request_latency').length,
    4,
  );
});
void test('k6 workload remains bounded without long-running or externally configured executors', () => {
  const { sandbox } = fixture();
  assert.equal(sandbox.options.scenarios.reads.iterations, 100);
  assert.equal(sandbox.options.scenarios.reads.vus, 2);
  assert.equal(sandbox.options.scenarios.writes.iterations, 20);
  assert.equal(sandbox.options.scenarios.writes.vus, 1);
  assert.equal(sandbox.options.thresholds.http_req_failed[0], 'rate==0');
});
void test('interactive demo rejects noninteractive execution before creating infrastructure', () => {
  const directory = path.join(root, '.tmp/validation');
  const before = fs.readdirSync(directory).sort();
  const result = spawnSync(
    process.execPath,
    [
      'frontend/scripts/run-integration.cjs',
      '--allow-test-writes',
      '--interactive-demo',
    ],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /visible local terminal/);
  assert.deepEqual(fs.readdirSync(directory).sort(), before);
});
void test('missing k6 rejects before creating infrastructure; no automatic download', () => {
  const directory = path.join(root, '.tmp/validation');
  const before = fs.readdirSync(directory).sort();
  const result = spawnSync(
    process.execPath,
    ['frontend/scripts/run-integration.cjs', '--allow-test-writes', '--k6'],
    {
      cwd: root,
      env: { ...process.env, QARYATI_TEST_K6: '' },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /already installed absolute k6/);
  assert.deepEqual(fs.readdirSync(directory).sort(), before);
});
