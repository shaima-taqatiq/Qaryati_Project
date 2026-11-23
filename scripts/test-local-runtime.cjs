const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (
  args.length !== 3 ||
  args[0] !== '--allow-test-writes' ||
  args[1] !== '--backup-manifest'
) {
  console.error(
    'Requires --allow-test-writes --backup-manifest <verified backup>. No resources created.',
  );
  process.exit(2);
}
const root = path.resolve(__dirname, '..'),
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-local-safety-'));
const report = path.join(
  root,
  '.tmp',
  'validation',
  'local-runtime-' + crypto.randomUUID(),
);
fs.mkdirSync(report, { recursive: true });
const env = {
  ...process.env,
  LOCALAPPDATA: parent,
  QARYATI_LOCAL_TEST_ROOT: parent,
  QARYATI_RECOVERY_MANIFEST: path.resolve(args[2]),
  QARYATI_LOCAL_TEST_REPORT: report,
};
const result = spawnSync(
  process.execPath,
  ['--test', path.join(root, 'test/security/local-runtime.integration.cjs')],
  { cwd: root, env, windowsHide: true, stdio: 'inherit', timeout: 240000 },
);
// The child owns teardown. Never remove a cluster whose stop cannot be verified.
const summary = path.join(report, 'summary.json');
if (fs.existsSync(summary)) {
  const value = JSON.parse(fs.readFileSync(summary));
  if (value.cleanup?.postgresStopped && value.cleanup?.servicesStopped) {
    const resolved = fs.realpathSync(parent);
    if (
      path.dirname(resolved).toLowerCase() ===
        fs.realpathSync(os.tmpdir()).toLowerCase() &&
      path.basename(resolved).startsWith('qaryati-local-safety-')
    )
      fs.rmSync(resolved, { recursive: true });
  }
}
console.log('Local runtime test report: ' + summary);
process.exitCode = result.status === 0 ? 0 : 1;
