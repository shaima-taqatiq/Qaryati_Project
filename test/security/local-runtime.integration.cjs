const { test } = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  https = require('node:https');
const { spawn, spawnSync } = require('node:child_process');
const safety = require('../../scripts/local-runtime/safety.cjs'),
  runtime = require('../../scripts/local-runtime/runtime.cjs');
const { Client } = require('pg');
require('reflect-metadata');
const { DataSource } = require('typeorm');
const { AppUser } = require('../../dist/users/entities/app-user.entity.js');
const { AuditLog } = require('../../dist/audit/entities/audit-log.entity.js');
const {
  bootstrapInitialAdmin,
} = require('../../dist/users/bootstrap-initial-admin.js');
const {
  LAST_ACTIVE_ADMIN_LOCK_KEY,
} = require('../../dist/users/users.service.js');
const { root } = safety;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
void test(
  'owned local runtime: initialization, read-only safety, migrations, bootstrap, HTTPS, restart and recovery',
  { timeout: 180000 },
  async () => {
    if (
      !process.env.QARYATI_LOCAL_TEST_ROOT ||
      process.env.LOCALAPPDATA !== process.env.QARYATI_LOCAL_TEST_ROOT
    )
      throw Error('Owned test root required');
    const report = {
      startedAt: new Date().toISOString(),
      checks: [],
      cleanup: {},
      status: 'FAIL',
    };
    let config, owner, first, second, service, browser, failed;
    const passed = (name) => report.checks.push({ name, status: 'PASS' });
    const makeSource = () =>
      new DataSource({
        type: 'postgres',
        ...safety.dataSourceConnection(config, 'owner'),
        entities: [AppUser, AuditLog],
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
    const stopService = async () => {
      if (service && service.exitCode === null) {
        if (service.connected) service.send('qaryati-stop');
        await new Promise((r) => {
          service.once('exit', r);
          setTimeout(r, 7000).unref();
        });
        if (service.exitCode === null)
          throw Error('Owned service did not stop gracefully');
      }
      if (
        config &&
        fs.existsSync(path.join(config.directory, 'application.lock'))
      )
        throw Error('Runtime lock was not released');
    };
    const launch = async () => {
      service = spawn(
        process.execPath,
        [path.join(root, 'scripts/local-runtime/cli.cjs'), 'start'],
        {
          cwd: root,
          env: { ...process.env },
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        },
      );
      const cert = fs.readFileSync(path.join(config.directory, 'tls-cert.pem'));
      for (let n = 0; n < 150; n++) {
        if (service.exitCode !== null)
          throw Error('Local runtime exited during readiness');
        try {
          const status = await new Promise((resolve, reject) => {
            https
              .get(
                {
                  host: '127.0.0.1',
                  port: config.httpsPort,
                  servername: 'localhost',
                  path: '/api/v1/auth/browser/session',
                  headers: { Host: 'localhost:' + config.httpsPort },
                  ca: cert,
                },
                (r) => {
                  r.resume();
                  resolve(r.statusCode);
                },
              )
              .on('error', reject);
          });
          if (status === 401) return;
        } catch {}
        await wait(100);
      }
      throw Error('HTTPS runtime readiness failed');
    };
    try {
      const originalOpenSSL=process.env.QARYATI_TEST_OPENSSL;
      process.env.QARYATI_TEST_OPENSSL=process.execPath;
      try {
        await assert.rejects(runtime.initialize(process.env.QARYATI_RECOVERY_MANIFEST),/subprocess failed/);
      } finally {
        if(originalOpenSSL===undefined)delete process.env.QARYATI_TEST_OPENSSL;
        else process.env.QARYATI_TEST_OPENSSL=originalOpenSSL;
      }
      const partial=runtime.readConfig();
      const partialResult=JSON.parse(fs.readFileSync(path.join(partial.directory,'initialization-failure.json')));
      assert.equal(partialResult.postgresStopped,true);
      assert.equal(fs.existsSync(path.join(partial.dataDirectory,'postmaster.pid')),false);
      const partialDirectory=fs.realpathSync(partial.directory);
      assert(partialDirectory.startsWith(fs.realpathSync(process.env.QARYATI_LOCAL_TEST_ROOT)+path.sep));
      fs.rmSync(partialDirectory,{recursive:true});
      passed('Failure after PostgreSQL startup cleans up its owned server before returning an error');
      config = await runtime.initialize(process.env.QARYATI_RECOVERY_MANIFEST);
      passed('Verified recovery backup and fresh owned cluster initialized');
      await assert.rejects(
        runtime.initialize(process.env.QARYATI_RECOVERY_MANIFEST),
        /already exists/,
      );
      passed('Duplicate initialization rejected without overwrite');
      await safety.verifyDatabase(config);
      passed('Read-only database identity and ownership marker verified');
      await runtime.migrate(config);
      await runtime.runtimePreflight(config);
      passed(
        'All 8 trusted migrations applied with restricted runtime permissions',
      );
      owner = new Client(safety.connection(config, 'owner'));
      await owner.connect();
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM app_user')).rows[0].count,
        ),
        0,
      );
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM village')).rows[0].count,
        ),
        0,
      );
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM source')).rows[0].count,
        ),
        0,
      );
      passed(
        'Initialization and migration create no accounts, villages or sources',
      );
      const limited = new Client(safety.connection(config, 'app'));
      await limited.connect();
      try {
        await assert.rejects(
          limited.query('CREATE TABLE forbidden_runtime_ddl(id int)'),
          (e) => e.code === '42501',
        );
        await assert.rejects(
          limited.query('DELETE FROM audit_log'),
          (e) => e.code === '42501',
        );
      } finally {
        await limited.end();
      }
      passed('App role cannot create schema objects or delete Audit');
      first = makeSource();
      second = makeSource();
      await first.initialize();
      await second.initialize();
      await assert.rejects(
        bootstrapInitialAdmin(first, {
          username: 'x',
          email: 'invalid',
          password: 'short',
        }),
      );
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM app_user')).rows[0].count,
        ),
        0,
      );
      passed('Invalid account input rejected without writes');
      const password = crypto.randomBytes(24).toString('base64url'),
        input = {
          username: 'isolated_admin_' + crypto.randomBytes(4).toString('hex'),
          email:
            'isolated_' +
            crypto.randomBytes(4).toString('hex') +
            '@example.test',
          password,
        };
      await owner.query(
        'ALTER SEQUENCE app_user_id_seq RESTART WITH 9007199254740992',
      );
      await owner.query(
        "CREATE FUNCTION isolated_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'isolated audit failure'; END $$",
      );
      await owner.query(
        'CREATE TRIGGER isolated_audit_failure BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION isolated_audit_failure()',
      );
      await assert.rejects(bootstrapInitialAdmin(first, input));
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM app_user')).rows[0].count,
        ),
        0,
      );
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM audit_log')).rows[0].count,
        ),
        0,
      );
      await owner.query('DROP TRIGGER isolated_audit_failure ON audit_log');
      await owner.query('DROP FUNCTION isolated_audit_failure()');
      passed(
        'Audit insertion failure rolls back the complete bootstrap transaction',
      );
      await owner.query('BEGIN');
      await owner.query('SELECT pg_advisory_xact_lock($1::bigint)', [
        LAST_ACTIVE_ADMIN_LOCK_KEY,
      ]);
      const pending = Promise.allSettled([
        bootstrapInitialAdmin(first, input),
        bootstrapInitialAdmin(second, {
          ...input,
          username: input.username + '_second',
          email: 'second_' + input.email,
        }),
      ]);
      let waiters = 0;
      for (let n = 0; n < 150; n++) {
        waiters = Number(
          (
            await owner.query(
              "SELECT count(DISTINCT pid) FROM pg_locks WHERE locktype='advisory' AND granted=false AND database=(SELECT oid FROM pg_database WHERE datname=current_database())",
            )
          ).rows[0].count,
        );
        if (waiters === 2) break;
        await wait(50);
      }
      assert.equal(waiters, 2);
      await owner.query('COMMIT');
      const outcomes = await pending;
      assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
      const rejected = outcomes.find((x) => x.status === 'rejected');
      assert.equal(rejected.reason.getStatus(), 409);
      passed(
        'Two independent transactions wait on the shared lock; exactly one first ADMIN succeeds',
      );
      const account = (
        await owner.query(
          'SELECT id::text AS id,username,email,password_hash,role,enabled FROM app_user',
        )
      ).rows;
      assert.equal(account.length, 1);
      assert(BigInt(account[0].id) > BigInt(Number.MAX_SAFE_INTEGER));
      assert.equal(
        await require('argon2').verify(account[0].password_hash, password),
        true,
      );
      const audit = (
        await owner.query(
          'SELECT user_id::text AS actor,entity_id::text AS entity_id,old_value,new_value,request_id FROM audit_log',
        )
      ).rows;
      assert.equal(audit.length, 1);
      assert.equal(audit[0].actor, null);
      assert.equal(audit[0].entity_id, account[0].id);
      assert.deepEqual(audit[0].new_value, { role: 'ADMIN', enabled: true });
      assert.doesNotMatch(
        JSON.stringify(audit),
        /password|token|credential|cookie/i,
      );
      assert(audit[0].request_id);
      passed(
        'Exact BIGINT identity, Argon2id and sanitized system Audit verified',
      );
      await owner.query('UPDATE app_user SET enabled=false');
      await assert.rejects(
        bootstrapInitialAdmin(first, input),
        (e) => e.getStatus() === 409,
      );
      await owner.query('UPDATE app_user SET enabled=true');
      passed(
        'Disabled existing ADMIN does not permit duplicate bootstrap or privilege recovery bypass',
      );
      await first.destroy();
      await second.destroy();
      await owner.end();
      owner = undefined;
      await launch();
      const { chromium } = require(
        path.join(root, 'frontend/node_modules/@playwright/test'),
      );
      const cert = fs.readFileSync(path.join(config.directory, 'tls-cert.pem'));
      const pin = crypto
        .createHash('sha256')
        .update(
          crypto.createPublicKey(cert).export({ type: 'spki', format: 'der' }),
        )
        .digest('base64');
      browser = await chromium.launch({
        executablePath:
          process.env.QARYATI_TEST_CHROME ||
          'C:/Program Files/Google/Chrome/Application/chrome.exe',
        headless: true,
        args: [
          '--ignore-certificate-errors-spki-list=' + pin,
          '--no-proxy-server',
        ],
      });
      const page = await browser.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('qaryati-language', 'en');
        localStorage.setItem('qaryati-theme', 'light');
      });
      await page.goto(config.origin);
      await page.locator('#login-email').fill(account[0].email);
      await page.locator('#login-password').fill(password);
      await page.locator('button[type=submit]').click();
      await page.locator('.workspace-layout').waitFor();
      assert(
        (await page.locator('.preview-identity').innerText()).includes(
          account[0].username,
        ),
      );
      passed(
        'Actual restricted-role NestJS and same-origin HTTPS frontend login in real Chrome',
      );
      await stopService();
      await runtime.stop(config);
      await runtime.startPostgres(config);
      await launch();
      await page.reload();
      await page.locator('.workspace-layout').waitFor();
      assert(
        (await page.locator('.preview-identity').innerText()).includes(
          account[0].username,
        ),
      );
      passed(
        'Persistent account and registered browser session survive PostgreSQL and application restart',
      );
      await browser.close();
      browser = undefined;
      await stopService();
      const dump = await runtime.backupDatabase(config);
      const meta = JSON.parse(fs.readFileSync(dump + '.json'));
      assert.equal(meta.sha256, safety.hash(fs.readFileSync(dump)));
      passed(
        'Database dump created exclusively and verified by SHA-256 and pg_restore listing',
      );
      const setup = new Client({
        host: '127.0.0.1',
        port: config.pgPort,
        user: config.setup.user,
        password: config.setup.password,
        database: 'postgres',
      });
      await setup.connect();
      try {
        await setup.query('BEGIN READ ONLY');
        const actual = (
          await setup.query(
            "SELECT current_setting('data_directory') AS directory",
          )
        ).rows[0];
        assert.equal(
          fs.realpathSync(actual.directory).toLowerCase(),
          fs.realpathSync(config.dataDirectory).toLowerCase(),
        );
        await setup.query('ROLLBACK');
        await setup.query(
          'CREATE DATABASE qaryati_local_recovery_test OWNER qaryati_local_owner',
        );
      } finally {
        await setup.end();
      }
      const pgpass = path.join(config.directory, 'recovery-pass');
      fs.writeFileSync(
        pgpass,
        `127.0.0.1:${config.pgPort}:qaryati_local_recovery_test:${config.owner.user}:${config.owner.password}\n`,
        { flag: 'wx', mode: 0o600 },
      );
      let restored;
      try {
        restored = spawnSync(
          path.join(runtime.binaries().pg, 'pg_restore.exe'),
          [
            '-h',
            '127.0.0.1',
            '-p',
            String(config.pgPort),
            '-U',
            config.owner.user,
            '-d',
            'qaryati_local_recovery_test',
            '--no-owner',
            '--no-privileges',
            '--no-password',
            dump,
          ],
          {
            windowsHide: true,
            env: { ...safety.appEnvironment(config), PGPASSFILE: pgpass },
            stdio: 'ignore',
            timeout: 60000,
          },
        );
      } finally {
        fs.unlinkSync(pgpass);
      }
      assert.equal(restored.status, 0);
      const recovery = new Client({
        ...safety.connection(config, 'owner'),
        database: 'qaryati_local_recovery_test',
      });
      await recovery.connect();
      try {
        const restoredUser = (
          await recovery.query(
            'SELECT id::text AS id,password_hash FROM app_user',
          )
        ).rows;
        assert.equal(restoredUser[0].id, account[0].id);
        assert.equal(
          await require('argon2').verify(
            restoredUser[0].password_hash,
            password,
          ),
          true,
        );
        assert.equal(
          Number(
            (await recovery.query('SELECT count(*) FROM audit_log')).rows[0]
              .count,
          ),
          1,
        );
      } finally {
        await recovery.end();
      }
      passed(
        'Backup restored into a separate owned recovery database; exact identity, login hash and Audit preserved',
      );
      report.status = 'PASS';
    } catch (error) {
      failed = error;
      if(!config){try{config=runtime.readConfig();}catch{}}
      report.failure =
        'Validation stopped; raw errors and sensitive account data are not saved.';
    } finally {
      if (browser) await browser.close().catch(() => {});
      try {
        await stopService();
        report.cleanup.servicesStopped = true;
      } catch {
        report.cleanup.servicesStopped = false;
      }
      if (first?.isInitialized) await first.destroy();
      if (second?.isInitialized) await second.destroy();
      if (owner) await owner.end().catch(() => {});
      if (config) {
        try {
          await runtime.stop(config);
          report.cleanup.postgresStopped = true;
        } catch {
          report.cleanup.postgresStopped = false;
        }
      } else report.cleanup.postgresStopped = !fs.existsSync(path.join(runtime.directory(),'postgres'));
      report.finishedAt = new Date().toISOString();
      if (!Object.values(report.cleanup).every(Boolean)) report.status = 'FAIL';
      fs.writeFileSync(
        path.join(process.env.QARYATI_LOCAL_TEST_REPORT, 'summary.json'),
        JSON.stringify(report, null, 2),
        { flag: 'wx' },
      );
    }
    if (failed) throw failed;
    assert.equal(report.status, 'PASS');
  },
);
