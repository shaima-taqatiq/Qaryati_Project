const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  args,
  safePlan,
  publicStatement,
  normalize,
} = require('../../scripts/profile-auth-database.cjs');
void test('profiling requires consent or read-only preflight', () => {
  assert.throws(() => args([]), /OPT_IN/);
  assert.equal(args(['--preflight-only']), true);
  assert.equal(args(['--allow-test-writes']), false);
});
void test('external databases and arbitrary profile sizes are rejected', () => {
  for (const value of [
    '--database=qaryati',
    '--host=example.test',
    '--rows=999999999',
    '--url=http://example.test',
  ])
    assert.throws(() => args(['--allow-test-writes', value]));
  assert.throws(() => args(['--allow-test-writes', '--allow-test-writes']));
});
void test('plan sanitization recursively excludes filter, output and credential-like values', () => {
  const p = safePlan({
    'Node Type': 'Index Scan',
    'Index Name': 'app_user_email_key',
    'Index Cond': "email = 'private@example.test'",
    Filter: "secret = 'credential'",
    Output: ['password_hash'],
    Plans: [{ 'Node Type': 'Result', Filter: 'opaque-jwt' }],
  });
  assert.equal(p['Index Name'], 'app_user_email_key');
  assert.equal(p.Plans[0]['Node Type'], 'Result');
  for (const value of [
    'private@example.test',
    'credential',
    'password_hash',
    'opaque-jwt',
  ])
    assert.ok(!JSON.stringify(p).includes(value));
});
void test('statement evidence retains parameterized SQL but not parameter values', () => {
  const q = publicStatement({
    sql: 'SELECT 1\n FROM auth_session WHERE id=$1',
    params: ['opaque-session', 'private@example.test', new Date(), null],
  });
  assert.equal(q.sql, 'SELECT 1 FROM auth_session WHERE id=$1');
  assert.deepEqual(q.parameterTypes, ['string', 'string', 'timestamp', 'null']);
  assert.ok(!JSON.stringify(q).includes('opaque-session'));
  assert.ok(!JSON.stringify(q).includes('private@example.test'));
});
void test('plan evidence keeps buffer and row counts rather than dropping useful measurements', () => {
  const p = safePlan({
    'Node Type': 'Seq Scan',
    'Actual Rows': 1,
    'Rows Removed by Filter': 99999,
    'Shared Hit Blocks': 1600,
    'Shared Read Blocks': 0,
  });
  assert.equal(p['Rows Removed by Filter'], 99999);
  assert.equal(p['Shared Hit Blocks'], 1600);
});
void test('SQL normalization permits comparison despite whitespace without rewriting predicates', () => {
  assert.equal(normalize(' SELECT 1 \n WHERE x=$1 '), 'SELECT 1 WHERE x=$1');
});
