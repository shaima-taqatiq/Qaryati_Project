const runtime = require('./runtime.cjs'),
  safety = require('./safety.cjs');
async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'preflight-source' && args.length === 0) {
    safety.verifyBaseline();
    runtime.binaries();
    console.log(
      'PASS: source/binary preflight; no database connection or resources created.',
    );
    return;
  }
  if (command === 'init') {
    if (args.length !== 2 || args[0] !== '--backup-manifest')
      throw Error(
        'init requires --backup-manifest with a verified recovery manifest',
      );
    const config = await runtime.initialize(args[1]);
    console.log(
      'Isolated persistent cluster created. No accounts, application fixtures, trust-store changes or migrations were executed.',
    );
    console.log('Next: local:migrate. Application origin: ' + config.origin);
    return;
  }
  if (
    ![
      'preflight',
      'migrate',
      'start',
      'stop',
      'backup',
      'bootstrap-admin',
    ].includes(command)
  )
    throw Error('Unknown local runtime command');
  if (command !== 'bootstrap-admin' && args.length)
    throw Error('Unsupported arguments');
  if (
    command === 'bootstrap-admin' &&
    (args.length !== 1 || args[0] !== '--approve-first-admin')
  )
    throw Error(
      'Separate explicit approval and --approve-first-admin required; no account created',
    );
  const config = runtime.readConfig();
  if (command === 'preflight') {
    await runtime.runtimePreflight(config);
    console.log(
      'PASS: read-only database identity, migration baseline/ledger and restricted application role.',
    );
  }
  if (command === 'migrate') {
    await runtime.startPostgres(config);
    const result = await runtime.migrate(config);
    console.log(
      'PASS: verified migrations complete; pending=' + result.pending.length,
    );
  }
  if (command === 'start') await runtime.start(config);
  if (command === 'stop') {
    await runtime.stop(config);
    console.log('Owned PostgreSQL stopped; persistent data preserved.');
  }
  if (command === 'backup')
    console.log(
      'Verified private backup: ' + (await runtime.backupDatabase(config)),
    );
  if (command === 'bootstrap-admin') {
    await safety.verifyDatabase(config, 'owner', true);
    const { readInitialAdminInput } = require('../../dist/users/bootstrap-admin-input.js');
    const input = await readInitialAdminInput(
      'Create the FIRST ADMIN in the verified isolated application database? Type CREATE FIRST ADMIN: ',
    );
    await runtime.bootstrap(config, input);
    console.log(
      'Initial ADMIN created transactionally. Sign in using the credentials you entered; no credentials have been printed or exported.',
    );
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      'Local runtime stopped safely. Check prerequisites, approved command, backup, database identity, permissions and migration baseline. Raw errors and credentials are not logged.',
    );
    process.exitCode = 1;
  });
module.exports = { main };
