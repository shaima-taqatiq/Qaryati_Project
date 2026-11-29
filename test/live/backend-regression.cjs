const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const { Client } = require('pg');

const root = path.resolve(__dirname, '../..');
const temp = path.join(root, '.tmp');
const configurations = new Set([
  'e2e',
  'geography',
  'history',
  'population',
  'rollback',
]);
const selected = process.argv.slice(2);
if (!selected.length || selected.some((name) => !configurations.has(name))) {
  throw Error(
    'Specify one or more of e2e, geography, history, population, rollback.',
  );
}
if (!process.env.QARYATI_TEST_PG_BIN)
  throw Error('Set QARYATI_TEST_PG_BIN to a PostgreSQL bin directory.');
const tool = (name) =>
  path.resolve(
    process.env.QARYATI_TEST_PG_BIN,
    name + (process.platform === 'win32' ? '.exe' : ''),
  );
for (const binary of ['pg_ctl', 'initdb']) fs.accessSync(tool(binary));
async function run() {
  fs.mkdirSync(temp, { recursive: true });
  const owned = fs.mkdtempSync(path.join(temp, 'backend-pg-'));
  const data = path.join(owned, 'data');
  const password = randomBytes(32).toString('hex');
  const pwfile = path.join(owned, 'password');
  const owner = 'regression_owner';
  let started = false;
  try {
    fs.writeFileSync(pwfile, password, { flag: 'wx', mode: 0o600 });
    try {
      execFileSync(
        tool('initdb'),
        [
          '-D',
          data,
          '-U',
          owner,
          '--auth=scram-sha-256',
          '--pwfile=' + pwfile,
          '--encoding=UTF8',
          '--locale=C',
        ],
        { windowsHide: true, stdio: 'ignore' },
      );
    } finally {
      fs.unlinkSync(pwfile);
    }
    const probe = net.createServer();
    await new Promise((resolve, reject) =>
      probe.once('error', reject).listen(0, '127.0.0.1', resolve),
    );
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    execFileSync(
      tool('pg_ctl'),
      [
        '-D',
        data,
        '-l',
        path.join(owned, 'postgres.log'),
        '-o',
        '-h 127.0.0.1 -p ' + port,
        '-w',
        'start',
      ],
      { windowsHide: true, stdio: 'ignore' },
    );
    started = true;
    const pg = new Client({
      host: '127.0.0.1',
      port,
      user: owner,
      password,
      database: 'postgres',
    });
    const rollback = 'qaryati_rollback_' + randomBytes(8).toString('hex');
    await pg.connect();
    try {
      const {
        rows: [identity],
      } = await pg.query(
        "SELECT current_setting('data_directory') AS dir, current_setting('server_version') AS version, current_user AS owner",
      );
      if (
        fs.realpathSync.native(identity.dir) !== fs.realpathSync.native(data) ||
        identity.owner !== owner
      )
        throw Error('Unexpected cluster identity');
      console.log('Verified disposable PostgreSQL ' + identity.version);
      for (const db of ['backend_e2e_test', 'qaryati_test', rollback])
        await pg.query('CREATE DATABASE ' + db);
    } finally {
      await pg.end();
    }
    const env = {
      ...process.env,
      DB_HOST: '127.0.0.1',
      DB_PORT: String(port),
      DB_USERNAME: owner,
      DB_PASSWORD: password,
      DB_DATABASE: 'backend_e2e_test',
      DB_RUN_MIGRATIONS: 'true',
      TEST_DB_NAME: 'qaryati_test',
      JWT_SECRET: randomBytes(48).toString('hex'),
      BROWSER_AUTH_ENABLED: 'false',
      QARYATI_ISOLATED_ROLLBACK: 'true',
      QARYATI_TEST_DB_HOST: '127.0.0.1',
      QARYATI_TEST_DB_PORT: String(port),
      QARYATI_TEST_DB_DATABASE: rollback,
      QARYATI_TEST_DB_USERNAME: owner,
      QARYATI_TEST_DB_PASSWORD: password,
      QARYATI_TEST_PG_DIRECTORY: data,
    };
    for (const name of selected) {
      const resultFile = path.join(temp, 'backend-' + name + '.json');
      const child = spawnSync(
        process.execPath,
        [
          '--experimental-vm-modules',
          'node_modules/jest/bin/jest.js',
          '--config',
          'test/jest-' + name + '.json',
          '--runInBand',
          '--cacheDirectory',
          path.join(temp, 'jest-cache'),
          '--json',
          '--outputFile',
          resultFile,
        ],
        { cwd: root, env, windowsHide: true, stdio: 'inherit' },
      );
      if (child.error) throw child.error;
      if (child.status !== 0) process.exitCode = 1;
    }
  } finally {
    if (started || fs.existsSync(path.join(data, 'postmaster.pid')))
      execFileSync(tool('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    if (
      path.dirname(owned) !== temp ||
      !path.basename(owned).startsWith('backend-pg-')
    )
      throw Error('Unexpected cleanup path');
    fs.rmSync(owned, { recursive: true, force: true });
    console.log("Removed this run's disposable PostgreSQL cluster.");
  }
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
