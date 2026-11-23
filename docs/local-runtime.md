# Secure persistent local runtime

Developer: **Diala Samer Bakeer**

## Scope and approval boundaries

This tooling runs the existing React/NestJS application against a **new independently owned persistent PostgreSQL cluster**. It does not migrate or connect to the original `qaryati` database. Source changes stay in `qaryati-frontend-experience`; persistent state is outside the repository and OneDrive under `%LOCALAPPDATA%/Qaryati/runtime-<workspace hash>`. There is no reset/delete command.

**Do not install certificate trust or create the first real ADMIN without separate explicit approval.** Initialization generates a certificate/key but never imports a certificate into Windows. No real ADMIN is created automatically. Test fixtures belong only in the opt-in temporary-cluster harness.

## Architecture and safeguards

```mermaid
flowchart LR
  Browser[Browser] -->|HTTPS, same origin| Proxy[Loopback HTTPS frontend and proxy]
  Proxy -->|fixed forwarded headers| API[NestJS, loopback only]
  API -->|restricted runtime role| DB[(Owned persistent PostgreSQL)]
  Verify[Read-only verifier] -->|identity and ledger checks| DB
  Migrate[Explicit migration command] -->|separate owner role, after verification| DB
  Bootstrap[Interactive one-time local CLI] -->|transaction and shared advisory lock| DB
```

The runtime validates a workspace-bound installation marker, exact database name, numeric loopback address, distinct ports, ordinary owned paths, server `data_directory`, server port, current role and database comment marker. Verification connections set `default_transaction_read_only=on` and use `BEGIN READ ONLY`; a mismatch permits no application or migration writes. Ambient `DB_*`, `DATABASE_URL`, `PGOPTIONS`, Node preload options and test flags are not passed to NestJS. The launcher uses an empty runtime directory rather than the project's `.env`.

Migration checksums are canonical UTF-8/LF hashes of all 14 original TypeScript/SQL files, checked against the immutable local Git object `f097ff9d5cf1bc1a765b08f7e382f2590e8a9b23`. The 8 registrations retain the original order, including equal timestamps. Migration execution compiles only the verified source; stale compiled migration artifacts are not trusted. There is no baseline regeneration command or implicit acceptance of changed migrations. A future approved migration requires an explicit reviewed baseline update. No historical migration is changed.

Roles are separated: cluster setup (local initialization only), non-superuser database owner (migrations/bootstrap), read-only verifier and restricted application login. The application cannot create schema objects or modify/delete Audit, and cannot update migration history. Secrets are randomly generated, stable across restarts and kept in a Windows directory with protected current-user-only ACLs. Read-time ACL verification rejects broadened directory permissions. They are not printed, exported to Postman or written into source. This is OS-access protection, not encrypted-at-rest storage or protection against a compromised Windows account.

Normal runtime uses `NODE_ENV=production`, the existing 5 attempts/60 seconds login policy, independent JWT/CSRF secrets, existing 900-second HS256 JWTs, database sessions/RBAC and secure cookies. Browser auth is enabled **only in the new runtime process environment**, not globally. HTTPS is same-origin. Trusted proxy scope is exactly loopback; forwarded protocol/address headers are overwritten. The frontend CSP allows only its exact inline preference initializer by hash, while inline style support preserves existing icons. TLS certificate trust is a separately approved manual step; never use blanket certificate-validation disabling.

## Prerequisites

Windows, Node 24, installed PostgreSQL 17 tools, OpenSSL, existing root/frontend dependencies, and built applications. No dependency or image download is performed. Binary overrides: `QARYATI_TEST_PG_BIN`, `QARYATI_TEST_OPENSSL`, `QARYATI_TEST_CHROME` for tests. The fixed Git baseline must exist in the local clone; no fetch is performed.

From the worktree root in VS Code:

```powershell
npm.cmd run build
npm.cmd run build --prefix frontend
npm.cmd run local:preflight:source
```

## Initialize once

A previously verified source backup is mandatory. Its manifest must cover all tracked files at the approved baseline and every copied snapshot hash must match. The recovery snapshot is not overwritten or automatically refreshed.

```powershell
npm.cmd run local:init -- --backup-manifest "<absolute-path-to-verified-backup-manifest.json>"
npm.cmd run local:migrate
npm.cmd run local:preflight
```

`init` rejects an existing installation rather than resetting it. It creates no users/villages/sources and runs no migrations. `migrate` explicitly applies the existing migration chain after the read-only identity/baseline check and configures runtime permissions. Existing official governorate migration seed content is preserved; no invented heritage content is added. Failures preserve partial state for review. Do not delete state or rerun destructive operations to bypass a failed check.

## First real ADMIN — separate approval required

After approval only:

```powershell
npm.cmd run local:bootstrap-admin -- --approve-first-admin
```

The CLI verifies the owned target before opening its write DataSource, requires an interactive terminal and the exact confirmation `CREATE FIRST ADMIN`, and prompts for username/email and a hidden password twice. Passwords are not accepted as command-line arguments or stored in configuration. Existing DTO constraints and the unchanged Argon2id hashing helper are reused.

The transaction acquires the existing Last Active Admin advisory lock, checks for **any** existing ADMIN (including disabled), inserts the precise BIGINT ID and records CREATE Audit atomically. The actor is `null` for the explicit system bootstrap; no human actor is invented. Only role/enabled metadata and a generated correlation ID are recorded. A duplicate or failed Audit rolls back the user insert. This is not a password reset mechanism, does not promote existing users and cannot be invoked through an HTTP endpoint. Later accounts/ADMINs use existing authenticated ADMIN APIs.

## Start and stop

```powershell
npm.cmd run local:start
```

The command starts only the owned cluster, verifies identity and the complete approved migration ledger, checks restricted permissions, and launches NestJS with `DB_RUN_MIGRATIONS=false`. It prints the generated `https://localhost:<port>` URL. The application runs in the foreground; operational F19 logging remains in the terminal. Until separately approved trust installation, an ordinary browser may reject the self-signed certificate. Do not bypass that warning as a permanent solution.

Use **Ctrl+C** to stop the app/proxy, then:

```powershell
npm.cmd run local:stop
```

Stopping does not delete data, credentials or the TLS key. Runtime PID files are not used to kill arbitrary processes. If an application lock survives an uncatchable process termination, stop and inspect ownership; there is no automatic stale-lock deletion.

## Backup and recovery

```powershell
npm.cmd run local:backup
```

Only the verified owned database is dumped. The output is an exclusive new UUID file under the private runtime backups directory, with SHA-256 metadata and a verified `pg_restore --list`. Dumps contain confidential account hashes and application data: never commit, upload or put them in the shared repository. A successful listing alone is not proof of restorable data; the temporary integration harness performs a complete restore into a separate owned recovery database and verifies exact IDs, hashes and Audit.

For source recovery, verify the 1:1 snapshot hashes in the original backup manifest and copy into a **new folder**, preserving the original workspace. Reconstruct excluded node_modules from lockfiles only when installation is separately authorized. The backup stores the worktree Git pointer, HEAD and a patch; it is not a standalone clone of shared Git metadata.

For database recovery, stop writes, verify the dump hash, create a new separately verified recovery cluster/database and restore there. Never automatically restore over `qaryati` or an existing application database. Validate migrations, account identities, Audit, login and counts before an explicitly approved cutover. No destructive rollback/down command is exposed by this tooling.

## Automated validation

```powershell
npm.cmd run test:local-safety
node scripts/test-local-runtime.cjs --allow-test-writes --backup-manifest "<verified-manifest>"
```

The integration harness replaces LOCALAPPDATA **only in its child test process** with a new owned temporary directory. It checks identity before writes, uses independent connections to prove bootstrap serialization, injects a temporary Audit failure to prove rollback, tests high BIGINT IDs, launches real Chrome with a process-local exact certificate SPKI pin, restarts PostgreSQL/NestJS and restores a database dump into another temporary database. It never creates fixtures in the persistent installation or changes the OS trust store. Reports use unique ignored `.tmp/validation/local-runtime-*` directories.

The standard Jest suite, PostgreSQL rollback runner, Newman, Chrome/HTTPS, cache and frontend workflows remain separate regression checks. Results must be reported from actual runs, not inferred from tool existence. Failures must be diagnosed and corrected within the approved narrow scope; significant architectural, contract or security changes require approval.

## Shared-file changes and limitations

`src/app.module.ts` retains the exact submitted inline migration list and accepts the strict `DB_RUN_MIGRATIONS` flag; undefined retains historical automatic migration startup. `src/main.ts` accepts loopback-only APP_HOST, preserving previous binding when absent. `UsersService` is restored byte-for-byte to the submitted implementation, including its original Argon2id call. A small bootstrap-only helper uses the same hashing policy; it is not a new dependency of UsersService. These minimal shared changes need team review before merge. PR #19/main are not modified.

Windows administrators and a compromised current Windows account remain trusted OS operators. This local single-process environment is not public production deployment, high availability, automated certificate rotation or distributed rate limiting. Certificate trust and the first real account are approval gates for each fresh installation; the owner reported completing them for the existing installation. No mock data, public ADMIN registration, password reset, refresh tokens, new schema, historical migration rewrite, Docker/k6 execution or Git submission is introduced.

## Windows ACL diagnosis — 2026-11-23

The first isolated initialization test stopped before writing installation credentials or creating PostgreSQL data. The directory ACL itself was protected and contained exactly one explicit current-user Allow/FullControl entry. The failure occurred before those conditions could be evaluated: Windows PowerShell 5.1 inherited a PSModulePath containing the host runtime's Microsoft.PowerShell.Security module. Get-Acl autoload selected that module, and loading Security.types.ps1xml failed with `AuthorizationManager check failed` / `CouldNotAutoloadMatchingModule`.

Read-only reproduction captured that exact import error. Reading the same directory through Windows PowerShell 5.1's native .NET `System.IO.Directory.GetAccessControl` succeeded. The bounded correction is to use that ACL reader instead of the autoloaded Get-Acl cmdlet. The protected-DACL, single-current-user Allow rule checks remain unchanged. No execution-policy bypass, module-path alteration, administrator grant or broadening of permissions is required. This diagnosis was recorded before changing the implementation. Dedicated tests must prove acceptance of a securely restricted directory and rejection of an inherited/insecure directory; earlier failed evidence is retained.

## PostgreSQL process diagnosis and bounded correction — 2026-11-23

A controlled experiment used one fresh SCRAM-protected temporary cluster. With Node spawnSync's piped stdio, pg_ctl reported `server started` and exit code 0 but also produced ETIMEDOUT while the background server retained inherited pipe handles. With identical arguments and ignored stdio, pg_ctl returned successfully in approximately 339ms. Read-only physical identity/readiness checks succeeded in both cases; the probe cluster was stopped and removed. Production timeouts were not increased.

Only pg_ctl commands use non-inherited/ignored stdio; PostgreSQL keeps its private server log. Startup still waits for readiness and then verifies the physical server/database independently. Initialization now owns a catch/cleanup path before returning configuration: a later failure stops only the verified owned server, records a sanitized failure marker and preserves partial files for review. Shutdown uses a read-only connection to the owned cluster's system database so it also works before application roles/database exist. It never kills by process name or trusts only a PID file. In isolated tests only, owned temporary directories may be removed after shutdown is verified; permanent installation data is never automatically deleted.

PostgreSQL's `inet_server_addr()::text` includes a `/32` suffix. Identity queries use `host(inet_server_addr())` and continue to require exactly `127.0.0.1`; this corrects representation without accepting other addresses. The isolated integration test injects a post-startup certificate-tool failure and requires cleanup before it proceeds to normal initialization.

## Minimal integration finalization

The optional extracted migration registry and pre-restoration source snapshots are preserved in a verified external local backup, outside the active source tree. The active AppModule list and UsersService hashing structure follow the submitted backend. The Mermaid sequence diagram is synchronized from submitted commit af711602 while retaining the approved browser-session read documentation. No API, entity, historical migration, teammate business module or frontend visual asset is changed by this simplification.

## Stale application lock recovery

A lock is deliberately not deleted automatically. A crash or forced terminal closure can leave `application.lock`; a live lock must never be treated as stale merely because a browser request failed. This procedure changes no database record and terminates no process.

1. Stop issuing writes. Record the error; do not reset, reinitialize or delete the runtime directory.
2. From the repository root, derive and validate the private installation without printing secrets:

```powershell
$localInfo = node -e "const r=require('./scripts/local-runtime/runtime.cjs');const c=r.readConfig();console.log(JSON.stringify({directory:r.directory(),apiPort:c.apiPort,httpsPort:c.httpsPort}))" | ConvertFrom-Json
$lockPath = Join-Path $localInfo.directory 'application.lock'
$lockItem = Get-Item -LiteralPath $lockPath -ErrorAction Stop
if ($lockItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Stop: linked lock' }
$record = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
if ($record.pid -isnot [long] -and $record.pid -isnot [int]) { throw 'Stop: invalid recorded PID' }
if ($record.pid -le 0) { throw 'Stop: invalid PID' }
try {
    $recordedProcess = [Diagnostics.Process]::GetProcessById($record.pid)
    throw 'Stop: recorded PID is alive; inspect its executable, command line and start time. Never kill it by name.'
} catch [ArgumentException] {
    # Only a definitely absent PID permits the next read-only check.
}
$listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if (@($listeners | Where-Object { $_.Port -in @($localInfo.apiPort, $localInfo.httpsPort) }).Count) {
    throw 'Stop: an application port is listening; establish ownership manually'
}
```

3. A live recorded PID is a STOP, including PID reuse or uncertain ownership. Inspect it read-only with `Get-CimInstance Win32_Process -Filter "ProcessId = <recorded-number>"` and compare executable/command line to this workspace's launcher and backend. An inaccessible process is not proof of absence. Do not terminate it. PostgreSQL on its separately owned port is allowed to remain running.
4. Only after the recorded PID is definitely absent, both application ports are unbound, the validated workspace path is correct and no other operator is starting it, preserve the old lock under a unique name:

```powershell
$preservedName = 'application.lock.stale-' + [guid]::NewGuid().ToString('N')
Rename-Item -LiteralPath $lockPath -NewName $preservedName -ErrorAction Stop
npm.cmd run local:preflight:source
npm.cmd run local:start
```

This is a deliberate operator recovery, not an atomic inter-process recovery API. Do not race another launcher. Keep the preserved lock for diagnosis. A failed check stops the procedure; it never grants broader permissions, kills unrelated processes, changes database identity or silently removes a live lock.

## Portable operation and team review

Use the repository root as the working directory rather than a contributor's absolute path. The private installation directory is derived from that workspace's real path; moving or cloning the repository does not automatically adopt an old installation. Keep the old private data and verified backup; initialize a separately approved installation rather than editing workspace identity markers. A fresh clone must contain the pinned Git baseline object (a shallow clone may not); the tool fails closed and does not fetch or regenerate a baseline automatically.

The `DB_RUN_MIGRATIONS` option defaults to the submitted behavior outside this launcher; the approved local launcher explicitly disables automatic migration startup. Normal startup is not a migration instruction. Shared startup/session endpoint changes require team review before integration, even though tests pass locally. Public proxy/certificate deployment, full Docker, distributed quotas and teammate-owned village read BIGINT contracts are separate team decisions.

## Fresh-clone setup qualification

On a newly approved clone, install the locked dependencies using `npm.cmd ci` and `npm.cmd ci --prefix frontend`, then build both applications. These installation commands are documentation, not packages installed during final validation. Source/binary preflight is database-independent; database preflight assumes the owned cluster is running, while `local:start` can start it and then verify it before backend writes.

Initialization still requires a verified external source-backup manifest. The approved limited correction accepts a canonical full commit ID only when that object exists locally, is a commit and descends from the unchanged trusted migration baseline (the baseline itself remains valid). File coverage is checked against the recorded commit, including files added in later commits; every copied snapshot entry must still match its SHA-256. Foreign workspace, incomplete manifest, missing/non-commit/unrelated object, omitted tracked files, tampered bytes and traversal are rejected. No ref names, abbreviated IDs, fetch or Git writes are used.

The snapshot may include uncommitted edits, so its bytes are checked against the manifest rather than falsely claimed identical to Git blobs. The current Windows operator remains trusted; hashes do not authenticate a maliciously replaced manifest. Keep the manifest and snapshot together outside the repository. A later commit no longer requires fabricated baseline HEAD metadata. Source-backup creation remains an explicit operator step, not automatic initialization: record the actual `git rev-parse HEAD`, workspace path, copied relative paths, file count and per-file SHA-256, verify the copies, and only then mark the manifest verified. A fresh clone still needs dependencies, binaries, the baseline object and this verified backup before initialization. Do not reuse a manifest from a different workspace or change historical migration checksums.

### Limited correction validation — 23 November 2026

`node --test test/security/source-backup.test.cjs` proves ten database-independent cases using existing local Git objects and owned temporary snapshots. The combined local safety/ACL/report-output regression passed 55 tests (45 existing + 10 new). Negative object tests can emit Git's expected missing-object diagnostic while the assertion passes. No database, migration, application server, real account or trust-store change occurs. Earlier integrated database/browser results remain separately dated evidence.
