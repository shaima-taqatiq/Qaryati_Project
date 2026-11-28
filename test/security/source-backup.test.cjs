const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const runtime = require('../../scripts/local-runtime/runtime.cjs');
const safety = require('../../scripts/local-runtime/safety.cjs');
const baseline = safety.verifyBaseline();
const git = (args) =>
  childProcess
    .execFileSync('git', args, {
      cwd: safety.root,
      encoding: 'utf8',
      windowsHide: true,
    })
    .trim();
const descendant = [
  git(['rev-parse', 'HEAD']),
  ...git([
    'for-each-ref',
    '--format=%(objectname)',
    'refs/heads',
    'refs/remotes',
  ]).split('\n'),
].find(
  (commit) =>
    commit !== baseline.sourceCommit &&
    childProcess.spawnSync(
      'git',
      ['merge-base', '--is-ancestor', baseline.sourceCommit, commit],
      { cwd: safety.root, windowsHide: true, stdio: 'ignore' },
    ).status === 0,
);
assert.ok(
  descendant,
  'A locally available descendant commit is required; tests never fetch or create commits.',
);
let directory, snapshot, entries;
const originalBaseline = fs.readFileSync(
  path.join(safety.root, 'scripts/local-runtime/migration-baseline.json'),
);
before(() => {
  directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'qaryati-source-backup-test-'),
  );
  snapshot = path.join(directory, 'snapshot');
  const newerFiles = git(['ls-tree', '-r', '--name-only', descendant]).split(
    '\n',
  );
  entries = [
    ...new Set([
      ...newerFiles,
      ...git(['ls-tree', '-r', '--name-only', baseline.sourceCommit]).split(
        '\n',
      ),
    ]),
  ].map((file) => {
    const target = path.resolve(snapshot, file);
    assert.ok(target.startsWith(snapshot + path.sep));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const current = path.join(safety.root, file);
    if (fs.existsSync(current)) fs.copyFileSync(current, target);
    else
      fs.writeFileSync(
        target,
        childProcess.execFileSync(
          'git',
          [
            'show',
            (newerFiles.includes(file) ? descendant : baseline.sourceCommit) +
              ':' +
              file,
          ],
          { cwd: safety.root, windowsHide: true },
        ),
      );
    return { path: file, sha256: safety.hash(fs.readFileSync(target)) };
  });
});
after(() => {
  assert.deepEqual(
    fs.readFileSync(
      path.join(safety.root, 'scripts/local-runtime/migration-baseline.json'),
    ),
    originalBaseline,
  );
  assert.deepEqual(safety.verifyBaseline(), baseline);
  if (directory) {
    const resolved = fs.realpathSync(directory);
    assert.equal(
      path.dirname(resolved).toLowerCase(),
      fs.realpathSync(os.tmpdir()).toLowerCase(),
    );
    assert.ok(
      path.basename(resolved).startsWith('qaryati-source-backup-test-'),
    );
    fs.rmSync(resolved, { recursive: true });
  }
});
function manifest(overrides = {}) {
  const value = {
    source: safety.root,
    verified: true,
    fileCount: entries.length,
    entries,
    head: descendant,
    ...overrides,
  };
  const file = path.join(directory, 'backup-manifest.json');
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
}
void test('original baseline backup remains accepted with verified snapshot hashes', () => {
  const file = manifest({ head: baseline.sourceCommit });
  assert.equal(runtime.verifyBackup(file), safety.hash(fs.readFileSync(file)));
});
void test('real existing descendant commit is accepted without Git writes or baseline changes', () => {
  assert.equal(git(['cat-file', '-t', descendant]), 'commit');
  assert.equal(runtime.verifyBackup(manifest()).length, 64);
});
void test('older commit outside the baseline descendant chain is rejected', () => {
  const older = git(['rev-parse', baseline.sourceCommit + '^']);
  assert.throws(
    () => runtime.verifyBackup(manifest({ head: older })),
    /does not descend/,
  );
});
void test('missing Git object and non-commit Git object are rejected', () => {
  assert.throws(
    () => runtime.verifyBackup(manifest({ head: '0'.repeat(40) })),
    /missing/,
  );
  const blob = git(['rev-parse', baseline.sourceCommit + ':README.md']);
  assert.throws(
    () => runtime.verifyBackup(manifest({ head: blob })),
    /missing/,
  );
});
void test('abbreviated IDs, refs and option-like commit values are rejected', () => {
  for (const head of [descendant.slice(0, 8), 'HEAD', '--all', null])
    assert.throws(
      () => runtime.verifyBackup(manifest({ head })),
      /Invalid backup commit/,
    );
});
void test('coverage comes from recorded newer commit including newly tracked files', () => {
  const original = childProcess.execFileSync;
  try {
    childProcess.execFileSync = function (command, args, options) {
      const result = original.call(this, command, args, options);
      if (
        command === 'git' &&
        args[0] === 'ls-tree' &&
        args.at(-1) === descendant
      )
        return result + 'new-tracked-source.ts\0';
      return result;
    };
    assert.throws(
      () => runtime.verifyBackup(manifest()),
      /omits tracked source/,
    );
  } finally {
    childProcess.execFileSync = original;
  }
});
void test('missing tracked snapshot entry is rejected', () => {
  const omitted = entries.slice(1);
  assert.throws(
    () =>
      runtime.verifyBackup(
        manifest({ entries: omitted, fileCount: omitted.length }),
      ),
    /omits tracked source/,
  );
});
void test('tampered snapshot bytes are rejected even with a valid newer commit', () => {
  const file = path.join(snapshot, entries[0].path);
  const saved = fs.readFileSync(file);
  try {
    fs.appendFileSync(file, '\nchanged');
    assert.throws(
      () => runtime.verifyBackup(manifest()),
      /verification failed/,
    );
  } finally {
    fs.writeFileSync(file, saved);
  }
});
void test('foreign workspace and incomplete verification remain rejected', () => {
  assert.throws(
    () => runtime.verifyBackup(manifest({ source: os.tmpdir() })),
    /another workspace/,
  );
  assert.throws(
    () => runtime.verifyBackup(manifest({ verified: false })),
    /Incomplete/,
  );
  assert.throws(
    () => runtime.verifyBackup(manifest({ fileCount: entries.length - 1 })),
    /Incomplete/,
  );
});
void test('snapshot traversal remains rejected without reading outside its owned directory', () => {
  const extra = [...entries, { path: '../outside', sha256: '0'.repeat(64) }];
  assert.throws(
    () =>
      runtime.verifyBackup(
        manifest({ entries: extra, fileCount: extra.length }),
      ),
    /verification failed/,
  );
});
