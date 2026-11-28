const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const runners = [
  ['postman', 'scripts/run-postman-regression.cjs', 'newman-results.json'],
  [
    'chrome-cache',
    'test/security/sensitive-cache.browser.cjs',
    'chrome-cache-results.json',
  ],
];
function removeOwnedTemp(directory) {
  if (!fs.existsSync(directory)) return;
  const target = fs.realpathSync(directory);
  assert.equal(fs.lstatSync(directory).isSymbolicLink(), false);
  assert.equal(
    path.dirname(target).toLowerCase(),
    fs.realpathSync(os.tmpdir()).toLowerCase(),
  );
  assert.match(
    path.basename(target),
    /^qaryati-(report-tests-|postman-|browser-validation-)/,
  );
  fs.rmSync(target, { recursive: true, force: true });
}
function fixture(t) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'qaryati-report-tests-'),
  );
  t.after(() => removeOwnedTemp(directory));
  return directory;
}
function load(root, source, overrides = {}) {
  const begin = source.indexOf('// Report output helpers:');
  const end = source.indexOf('// End report output helpers.', begin);
  assert.ok(begin >= 0 && end > begin);
  const context = vm.createContext({ fs, path, crypto, root, ...overrides });
  vm.runInContext(source.slice(begin, end), context);
  return context;
}
for (const [kind, relative, filename] of runners) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  void test(`${kind}: repeated runs allocate distinct ignored directories`, (t) => {
    const repo = fixture(t),
      c = load(repo, source);
    const outputs = Array.from({ length: 20 }, () =>
      c.createReportOutput(kind, filename),
    );
    assert.equal(new Set(outputs.map((x) => x.directory)).size, 20);
    for (const output of outputs) {
      assert.equal(
        path.dirname(output.directory),
        path.join(repo, '.tmp', 'validation'),
      );
      assert.equal(path.basename(output.file), filename);
      c.writeReportOutput(output, { status: 'PASS' });
      assert.equal(JSON.parse(fs.readFileSync(output.file)).status, 'PASS');
    }
    assert.match(
      fs.readFileSync(path.join(root, '.gitignore'), 'utf8'),
      /^\.tmp\r?$/m,
    );
  });
  void test(`${kind}: historical and existing report files are preserved`, (t) => {
    const repo = fixture(t),
      c = load(repo, source);
    fs.mkdirSync(path.join(repo, 'docs', 'evidence'), { recursive: true });
    const history = path.join(repo, 'docs', 'evidence', 'history.json');
    fs.writeFileSync(history, 'historical bytes');
    const output = c.createReportOutput(kind, filename);
    c.writeReportOutput(output, { status: 'FAIL' });
    const previous = fs.readFileSync(output.file);
    assert.throws(() => c.writeReportOutput(output, { status: 'PASS' }), {
      code: 'EEXIST',
    });
    assert.deepEqual(fs.readFileSync(output.file), previous);
    assert.equal(fs.readFileSync(history, 'utf8'), 'historical bytes');
  });
  void test(`${kind}: directory collision fails without reusing or deleting it`, (t) => {
    const repo = fixture(t),
      c = load(repo, source, { crypto: { randomUUID: () => 'collision' } });
    const output = c.createReportOutput(kind, filename);
    fs.writeFileSync(
      path.join(output.directory, 'keep'),
      'owned by previous run',
    );
    assert.throws(() => c.createReportOutput(kind, filename), {
      code: 'EEXIST',
    });
    assert.equal(
      fs.readFileSync(path.join(output.directory, 'keep'), 'utf8'),
      'owned by previous run',
    );
  });
  for (const ancestor of ['.tmp', '.tmp/validation']) {
    void test(`${kind}: rejects file at ${ancestor}`, (t) => {
      const repo = fixture(t),
        c = load(repo, source),
        target = path.join(repo, ancestor);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, 'preserve');
      assert.throws(
        () => c.createReportOutput(kind, filename),
        /ordinary repository/,
      );
      assert.equal(fs.readFileSync(target, 'utf8'), 'preserve');
    });
  }
  void test(`${kind}: rejects linked output ancestors`, (t) => {
    const repo = fixture(t),
      external = fixture(t),
      c = load(repo, source);
    fs.symlinkSync(
      external,
      path.join(repo, '.tmp'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    assert.throws(
      () => c.createReportOutput(kind, filename),
      /ordinary repository/,
    );
    assert.deepEqual(fs.readdirSync(external), []);
    fs.unlinkSync(path.join(repo, '.tmp'));
  });
  void test(`${kind}: rejects replacement of an allocated directory with a link`, (t) => {
    const repo = fixture(t),
      external = fixture(t),
      c = load(repo, source);
    const output = c.createReportOutput(kind, filename);
    fs.rmdirSync(output.directory);
    fs.symlinkSync(
      external,
      output.directory,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    assert.throws(() => c.writeReportOutput(output, {}), /changed or escaped/);
    assert.deepEqual(fs.readdirSync(external), []);
    fs.unlinkSync(output.directory);
  });
  void test(`${kind}: failed writes remove only their own partial file`, (t) => {
    const repo = fixture(t),
      injected = {
        ...fs,
        writeFileSync(fd) {
          fs.writeSync(fd, 'partial');
          throw new Error('simulated disk failure');
        },
      };
    const c = load(repo, source, { fs: injected }),
      output = c.createReportOutput(kind, filename);
    const sibling = path.join(output.directory, 'preserve');
    fs.writeFileSync(sibling, 'untouched');
    assert.throws(
      () => c.writeReportOutput(output, {}),
      /simulated disk failure/,
    );
    assert.equal(fs.existsSync(output.file), false);
    assert.equal(fs.readFileSync(sibling, 'utf8'), 'untouched');
  });
  void test(`${kind}: serialization failure creates no incomplete report`, (t) => {
    const repo = fixture(t),
      c = load(repo, source),
      output = c.createReportOutput(kind, filename);
    const circular = {};
    circular.self = circular;
    assert.throws(() => c.writeReportOutput(output, circular), /circular/i);
    assert.deepEqual(fs.readdirSync(output.directory), []);
  });
  void test(`${kind}: report allocation precedes infrastructure setup`, () => {
    const main = source.slice(source.indexOf('async function main() {'));
    assert.ok(
      main.indexOf('createReportOutput(') < main.indexOf('fs.mkdtempSync('),
    );
    assert.ok(
      source.lastIndexOf('writeReportOutput(reportOutput, result)') >
        source.lastIndexOf('fs.rmSync(target'),
    );
    assert.doesNotMatch(source, /fs\.writeFileSync\(reportFile/);
  });
  for (const writeFails of [false, true]) {
    void test(`${kind}: actual cleanup orchestration survives failed run${writeFails ? ' and report write' : ''}`, async (t) => {
      const repo = fixture(t),
        logs = [],
        prefix =
          kind === 'postman'
            ? 'qaryati-postman-'
            : 'qaryati-browser-validation-';
      const owned = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
      t.after(() => removeOwnedTemp(owned));
      let ended = 0;
      const fakeFs = writeFails
        ? {
            ...fs,
            writeFileSync(fd) {
              fs.writeSync(fd, 'partial');
              throw new Error('simulated report failure');
            },
          }
        : fs;
      const c = load(repo, source, {
        fs: fakeFs,
        os,
        process: { once() {}, emit() {}, exitCode: 0 },
        console: {
          log(x) {
            logs.push(x);
          },
          error(x) {
            logs.push(x);
          },
        },
        setTimeout: () => ({ unref() {} }),
        clearTimeout() {},
        pause: async () => {},
        checks: [],
        result: {},
        failed: false,
        reportOutput: undefined,
        pg: undefined,
        api: undefined,
        chrome: undefined,
        cdp: undefined,
        db: {
          end: async () => {
            ended++;
          },
        },
        owner: undefined,
        exited: () => true,
        expired: () => true,
        tlsServer: undefined,
        evilServer: undefined,
        plainServer: undefined,
        preserved: [],
        databaseVerified: false,
        phase: 'simulated failure',
        uiMode: false,
        temp: kind === 'chrome-cache' ? owned : undefined,
        clusterRoot: kind === 'postman' ? owned : undefined,
        evaluate: async () => {
          throw new Error('No browser permitted');
        },
      });
      c.main = async () => {
        c.reportOutput = c.createReportOutput(kind, filename);
        throw new Error('simulated test failure');
      };
      await vm.runInContext(
        source.slice(source.lastIndexOf('(async () => {')),
        c,
      );
      assert.equal(ended, 1);
      assert.equal(fs.existsSync(owned), false);
      assert.equal(c.process.exitCode, 1);
      if (writeFails) {
        assert.equal(fs.existsSync(c.reportOutput.file), false);
        assert.ok(logs.some((x) => x.includes('cleanup has already run')));
      } else {
        const report = JSON.parse(fs.readFileSync(c.reportOutput.file));
        assert.equal(report.status, 'FAIL');
        assert.equal(report.cleanup.temporaryFilesRemoved, true);
      }
    });
  }
}
