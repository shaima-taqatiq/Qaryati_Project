const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const {
  parseArgs,
  quantiles,
  summarize,
  verifyLocalTarget,
  lookupSQL,
} = require('../../scripts/run-auth-performance.cjs');
void test('explicit write consent or read-only preflight is required', () => {
  assert.throws(() => parseArgs([]), /OPT_IN/);
  assert.deepEqual(parseArgs(['--preflight-only']), { preflight: true });
  assert.deepEqual(parseArgs(['--allow-test-writes']), { preflight: false });
});
void test('external target, duration and concurrency overrides cannot bypass bounds', () => {
  for (const arg of [
    '--url=https://example.test',
    '--database=qaryati',
    '--concurrency=500',
    '--duration=9999',
    '--allow-test-writes --url=x',
  ])
    assert.throws(() => parseArgs(['--allow-test-writes', arg]));
  assert.throws(() =>
    parseArgs(['--allow-test-writes', '--allow-test-writes']),
  );
});
void test('request routes are allowlisted and owned port is bounded', () => {
  for (const route of [
    '/api/v1/auth/login',
    '/api/v1/auth/logout',
    '/api/v1/auth/logout-all',
    '/api/v1/users/9007199254740993',
    '/api/v1/users/paginated?size=20',
  ])
    assert.doesNotThrow(() => verifyLocalTarget(49152, route));
  for (const route of [
    'https://example.test',
    '/api/v1/villages',
    '/api/v1/users/../auth/login',
    '/api/v1/users/paginated?size=10000',
  ])
    assert.throws(() => verifyLocalTarget(49152, route));
  for (const port of [0, 65536, '3000', NaN])
    assert.throws(() => verifyLocalTarget(port, '/api/v1/auth/login'));
});
void test('nearest-rank quantiles preserve input and handle insufficient samples', () => {
  const samples = [4, 1, 3, 2];
  const q = quantiles(samples);
  assert.equal(q.p50, 2);
  assert.equal(q.p95, 4);
  assert.equal(q.p99, 4);
  assert.deepEqual(samples, [4, 1, 3, 2]);
  assert.equal(quantiles([]), null);
});
void test('success percentiles exclude fast 429 responses and report policy rejections separately', () => {
  const s = summarize(
    [
      { status: 200, ms: 100 },
      { status: 200, ms: 200 },
      { status: 429, ms: 1 },
    ],
    1000,
    2,
    [200, 429],
  );
  assert.equal(s.requestsPerSecond, 3);
  assert.equal(s.latencyMs.successful.p50, 100);
  assert.equal(s.latencyMs.rejected.p50, 1);
  assert.equal(s.httpNon2xxRate, 1 / 3);
  assert.equal(s.unexpectedOutcomeRate, 0);
  assert.equal(s.statusDistribution[429], 1);
});
void test('network failures count as unexpected outcomes without fabricated success latency', () => {
  const s = summarize([{ status: 0, ms: 5000 }], 5000, 1, [200]);
  assert.equal(s.unexpectedOutcomeRate, 1);
  assert.equal(s.latencyMs.successful, null);
});
void test('session lookup probe extracts current parameterized production SELECT', () => {
  const sql = lookupSQL();
  assert.match(sql, /SELECT 1 FROM auth_session/);
  for (const n of [1, 2, 3, 4]) assert.ok(sql.includes('$' + n));
  assert.match(sql, /revoked_at IS NULL/);
  assert.doesNotMatch(sql, /;|\$\{/);
});
void test('private backend mode cannot be invoked without owned IPC', () => {
  const r = spawnSync(
    process.execPath,
    [
      path.resolve(__dirname, '../../scripts/run-auth-performance.cjs'),
      '--owned-backend',
    ],
    { encoding: 'utf8', timeout: 5000, windowsHide: true },
  );
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
});
