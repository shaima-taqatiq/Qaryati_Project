const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { Client } = require('pg');
const root = path.resolve(__dirname, '..');
const pgBin =
  process.env.QARYATI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin';
const binary = (name) =>
  path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : ''));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (file) =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const preserved = ['.env', 'docs/Pull Reques']
  .map((file) => path.join(root, file))
  .filter(fs.existsSync)
  .map((file) => ({ file, hash: hash(file) }));
let clusterRoot, dataDirectory, pg, connection, results, failure;
let testProcess;
let interrupted = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    interrupted = true;
    testProcess?.kill();
  });
}
const checkInterrupted = () => {
  if (interrupted)
    throw new Error(
      'Rollback test run interrupted; cleaning up the owned cluster.',
    );
};
const password = crypto.randomBytes(32).toString('hex');

async function main() {
  if (!fs.existsSync(binary('initdb')))
    throw new Error(
      'PostgreSQL tools not found; set QARYATI_TEST_PG_BIN to an existing PostgreSQL bin directory. No shared-database fallback exists.',
    );
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  clusterRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qaryati-rollback-'));
  dataDirectory = path.join(clusterRoot, 'data');
  const passwordFile = path.join(clusterRoot, 'initial-password');
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    const initialized = spawnSync(
      binary('initdb'),
      [
        '-D',
        dataDirectory,
        '-U',
        'qaryati_rollback_owner',
        '--auth=scram-sha-256',
        '--pwfile=' + passwordFile,
        '--encoding=UTF8',
        '--locale=C',
        '--no-instructions',
      ],
      { stdio: 'ignore', windowsHide: true, timeout: 60000 },
    );
    if (initialized.status !== 0)
      throw new Error('Independent PostgreSQL initialization failed.');
  } finally {
    fs.unlinkSync(passwordFile);
  }
  pg = spawn(
    binary('postgres'),
    ['-D', dataDirectory, '-h', '127.0.0.1', '-p', String(port)],
    { stdio: 'ignore', windowsHide: true },
  );
  for (let attempt = 0; attempt < 80; attempt++) {
    checkInterrupted();
    if (pg.exitCode !== null)
      throw new Error('Independent PostgreSQL exited before readiness.');
    const candidate = new Client({
      host: '127.0.0.1',
      port,
      user: 'qaryati_rollback_owner',
      password,
      database: 'postgres',
      connectionTimeoutMillis: 1000,
    });
    try {
      await candidate.connect();
      connection = candidate;
      break;
    } catch {
      await candidate.end().catch(() => {});
      await sleep(200);
    }
  }
  if (!connection)
    throw new Error('Independent PostgreSQL did not become ready.');
  const identity = (
    await connection.query(
      "SELECT current_setting('data_directory') AS directory",
    )
  ).rows[0];
  if (
    fs.realpathSync(identity.directory).toLowerCase() !==
    fs.realpathSync(dataDirectory).toLowerCase()
  )
    throw new Error('PostgreSQL identity mismatch: refusing writes.');
  const database = 'qaryati_rollback_' + crypto.randomBytes(8).toString('hex');
  checkInterrupted();
  await connection.query('CREATE DATABASE ' + database);
  await connection.end();
  connection = undefined;
  const env = {
    ...process.env,
    QARYATI_ISOLATED_ROLLBACK: 'true',
    QARYATI_TEST_DB_HOST: '127.0.0.1',
    QARYATI_TEST_DB_PORT: String(port),
    QARYATI_TEST_DB_USERNAME: 'qaryati_rollback_owner',
    QARYATI_TEST_DB_PASSWORD: password,
    QARYATI_TEST_DB_DATABASE: database,
    QARYATI_TEST_PG_DIRECTORY: dataDirectory,
  };
  for (const key of Object.keys(env))
    if (key.startsWith('DB_') || key === 'PGOPTIONS' || key === 'DATABASE_URL')
      delete env[key];
  const outputFile = path.join(clusterRoot, 'jest-results.json');
  const child = spawn(
    process.execPath,
    [
      '--experimental-vm-modules',
      path.join(root, 'node_modules/jest/bin/jest.js'),
      '--config',
      'test/jest-rollback.json',
      '--runInBand',
      '--json',
      '--outputFile',
      outputFile,
    ],
    { cwd: root, env, stdio: 'inherit', windowsHide: true },
  );
  testProcess = child;
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 120000);
  timeout.unref();
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  clearTimeout(timeout);
  checkInterrupted();
  if (timedOut) throw new Error('Rollback suite exceeded its safety timeout.');
  if (fs.existsSync(outputFile)) {
    const raw = JSON.parse(fs.readFileSync(outputFile));
    results = {
      suites: raw.numPassedTestSuites,
      passed: raw.numPassedTests,
      failed: raw.numFailedTests,
      skipped: raw.numPendingTests,
    };
  }
  if (code !== 0)
    throw new Error('PostgreSQL rollback integration tests failed.');
}

(async () => {
  try {
    await main();
  } catch (error) {
    failure = String(error.message).split(password).join('[REDACTED]');
  }
  if (connection) await connection.end().catch(() => {});
  let stopped = !pg || pg.exitCode !== null;
  if (pg && !stopped) {
    const result = spawnSync(
      binary('pg_ctl'),
      ['-D', dataDirectory, '-m', 'fast', '-w', '-t', '15', 'stop'],
      { stdio: 'ignore', windowsHide: true, timeout: 20000 },
    );
    stopped = result.status === 0;
  }
  let removed = false;
  if (clusterRoot && stopped) {
    const resolved = fs.realpathSync(clusterRoot);
    const parent = fs.realpathSync(os.tmpdir());
    if (
      path.dirname(resolved).toLowerCase() === parent.toLowerCase() &&
      path.basename(resolved).startsWith('qaryati-rollback-')
    ) {
      fs.rmSync(resolved, { recursive: true, force: true });
      removed = true;
    } else failure = 'Cleanup refused: temporary path identity mismatch.';
  }
  const unchanged = preserved.every(
    (entry) => fs.existsSync(entry.file) && hash(entry.file) === entry.hash,
  );
  console.log(
    JSON.stringify(
      {
        task: 'PostgreSQL transaction rollback',
        result: !failure && stopped && removed && unchanged ? 'PASS' : 'FAIL',
        tests: results,
        separatePostgresProcess: true,
        sharedDatabaseConnected: false,
        cleanup: {
          stopped,
          temporaryFilesRemoved: removed,
          preservedFilesUnchanged: unchanged,
        },
        ...(failure && { error: failure }),
      },
      null,
      2,
    ),
  );
  if (failure || !stopped || !removed || !unchanged) process.exitCode = 1;
})();
