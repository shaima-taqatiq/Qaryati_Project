# Backend Validation and Test Reproducibility

## Testing strategy

| Layer | What it verifies | Data and dependencies |
| --- | --- | --- |
| Unit and focused Jest tests | DTO validation, policies, mappers, guards, service decisions, and Postman collection structure, scripts, and method/path coverage. Run the default suite with `npm.cmd test -- --runInBand`. | In-memory fixtures, mocked TypeORM repositories and collaborators, and offline Postman script execution. Focused HTTP tests use real Nest routing and guards with controlled dependencies where the test is about the HTTP contract. |
| Integration and isolated PostgreSQL tests | Real migrations, constraints, optimistic locking, transactions, rollback, and persistence across modules. Use the dedicated PostgreSQL runner and the module-specific Jest configurations under `test/`. | A verified disposable database, the application migrations, and small deterministic fixtures. Seed only the records needed for each case. Roll back transactional fixtures or delete the owned database at the end. |
| Postman and Newman API regression | API behavior through the running application, including Bearer and browser sessions, role enforcement, REST responses, version conflicts, and multi-request workflows. The project-wide coverage spec compares all requests with the 84 OpenAPI operations. | Real HTTP, authentication, migrations, and PostgreSQL. Use a new database per collection and keep generated credentials, sessions, and IDs local to the run. Geocoding uses a loopback provider stub for repeatable upstream responses, retries, and error cases. [Postman guide](postman-api-testing.md) |
| k6 performance validation | Latency, throughput, error rates, and concurrency under controlled workloads. Run the appropriate P3 or team workload against the profile described in its report. | A disposable database seeded for the selected workload and a separate API instance. Read and write workloads use the same workload-specific fixture definitions across comparable runs. Run the cleanup SQL against the owned test database or dispose of that database. [P3 performance](performance-p3.md) |

Use synthetic fixture data and assign a distinct database identity to each live run. Verify the database and API addresses before applying migrations or enabling writes. Keep the shared PostgreSQL container and volume outside the test setup. Tear down the owned API, database, cluster or Compose project, and any local provider stub even when a test fails. Retain counts and sanitized results for reproducibility.

Mocks make unit tests deterministic and isolate the behavior under test. Keep PostgreSQL in the loop for SQL, constraints, migrations, and concurrency. Use actual session issuance and revocation for Newman. Stub the external provider at its HTTP boundary so the API still exercises its own timeout, retry, cache, and error handling.

## Integrated application acceptance

For the latest executed checks and exact command list, see [final integration evidence](final-integration-evidence.md). Use [the isolated verification demonstration](verification-demonstration.md) and [bounded optional k6 preparation](individual-performance-validation.md). No k6 installation or workload execution occurred in that acceptance.

These tools validate the existing backend; they do not change its API or enable browser authentication in the normal application. Historical evidence under `docs/evidence` remains immutable. Adding a tool to the local working tree does not make it available in a remote clone until the owner separately approves Git operations.

## Prerequisites

- Node.js 24 (the previously executed version was 24.21.0) and the development dependencies recorded in `package-lock.json`. On a separately authorized fresh setup, use `npm.cmd ci`; no install was performed for this tooling change.
- A completed `npm.cmd run build` before either full validator. Preflight checks file presence, not freshness: rebuild after source changes. Do not run the OpenAPI tool while a build deletes/recreates `dist`.
- The contract at `docs/authentication-users-verification.openapi.json` and the local meta-schema at `scripts/fixtures/openapi-3.0-meta-schema.json` must be included. The meta-schema is the unchanged cached source identified by `https://spec.openapis.org/oas/3.0/schema/2024-10-18`; no schema download occurs at runtime.
- Chrome security currently supports **Windows only**. Install/provide PostgreSQL server tools (`initdb.exe`, `postgres.exe`, `pg_ctl.exe`), Chrome and OpenSSL independently. Previously executed external-runner checks used PostgreSQL 17.2, Chrome 157.0.8103.80 and OpenSSL 3.5.9. Earlier packaged-runner evidence recorded 61 Chrome/HTTPS checks. The later access-session validation on 2026-11-21 recorded 68 Chrome/HTTPS checks and 41 sensitive-cache checks. These precede the latest Audit index migration; neither browser suite was rerun after that migration. See the [dated validation index](backend-validation-index.md) for the actual reports and execution scope. Linux/macOS and other browser versions are not certified.
- Chrome uses native Node WebSocket and Chrome DevTools Protocol; Playwright or another browser framework is not required. OpenAPI directly depends on the already-locked `ajv@8.20.0` and `ajv-formats@3.0.1`, alongside existing application validation packages.

## Optional binary paths

| Environment variable   | Value                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `QARYATI_TEST_PG_BIN`  | Absolute directory containing the three PostgreSQL executables. Default: `%ProgramFiles%/PostgreSQL/17/bin`. |
| `QARYATI_TEST_CHROME`  | Absolute Chrome executable path. Default: `%ProgramFiles%/Google/Chrome/Application/chrome.exe`.             |
| `QARYATI_TEST_OPENSSL` | Absolute OpenSSL executable path. Default: `%ProgramFiles%/Git/usr/bin/openssl.exe`.                         |

Overrides select trusted local executables, not shell command strings. Supply overrides if defaults are absent; there is no automatic installation. Preflight checks existing files/access, not binary authenticity, versions, or their complete runtime compatibility. Do not use untrusted executables or a modified Node runtime. These tools do not accept external API URLs or database connection parameters.

## Safe preflight only

Run from the repository root with dependencies and build already available:

```powershell
npm.cmd run validate:openapi -- --preflight-only
npm.cmd run test:chrome:opt-in -- --preflight-only
```

These modes only inspect local prerequisites. They do not start a database, server or browser, execute external binaries, generate credentials/certificates, create report directories, or claim tests passed. Missing prerequisites or invalid arguments exit nonzero. Chrome invoked without either `--preflight-only` or `--allow-test-writes` rejects immediately. `test:chrome:opt-in` does not automatically supply consent or run a build.

## Full OpenAPI validation: separate execution

After a completed build and separate approval to run the validator:

```powershell
npm.cmd run validate:openapi
```

This is a database-independent validation: it checks the OpenAPI document, local references and examples, compiled response mapper/DTOs, controller method/path/role/status metadata, error codes, response cache headers and documentation links. It imports the scoped compiled classes, not AppModule or the bootstrap entry point. It does not prove live HTTP behavior. The retained validator adapts draft-04 boolean exclusive bounds for Ajv; its report explicitly labels this adaptation rather than claiming an unmodified native draft-04 engine.

## Real Chrome/HTTPS security: explicit opt-in and separate approval

The following command **creates infrastructure and writes disposable database fixtures**. It was not executed during the earlier tooling-only phase; it was subsequently executed successfully in the isolated validation dated 2026-11-21. That recorded execution is not permission to start another run:

```powershell
npm.cmd run test:chrome:opt-in -- --allow-test-writes
```

Preflight completes before creating any report directory, temporary cluster, server or browser. The runner creates its own loopback PostgreSQL cluster on a free port, verifies its exact data directory and generated database name, and then starts the built backend. Normal application startup migrations run only in that verified disposable database. It never loads project `.env` into the backend; child settings use an explicit OS-variable allowlist and generated credentials. Browser authentication is enabled only in this child process; the normal default remains unchanged. Login protection remains five requests per minute, including intentional pacing in the existing checks.

It owns a fresh Chrome profile and short-lived self-signed TLS certificate. Only the exact certificate SPKI is accepted inside that disposable Chrome process; Windows certificate trust and hosts files are not modified. Test hostnames resolve to loopback through Chrome process arguments. No general certificate-error bypass or external service target is accepted. HTTP caching is disabled for these security checks; this does not replace the separate cache probe.

The existing cleanup stops owned children/PostgreSQL, closes local servers and removes only a verified temporary directory under the OS temp root with the owned prefix. Cleanup failure produces a failed report; force-killing the Node process or losing power can prevent cleanup and requires operator inspection. Reports exclude raw browser/database errors, credentials, JWTs, cookies, CSRF material and certificate private keys.

## New reports, never historical overwrites

Full runs create a unique directory under the already-ignored `.tmp/validation/`:

- `openapi-<unique suffix>/openapi-results.json`
- `chrome-security-<unique suffix>/chrome-security-results.json`
- `postman-<UUID>/newman-results.json` (CLI regression or UI-session summary)
- `chrome-cache-<UUID>/chrome-cache-results.json`

The scripts reject symbolic-link/non-directory output ancestors, check the resolved destination, allocate the directory exclusively and write report files with exclusive creation. No arbitrary output-path override is accepted. The relative report location is printed; `--preflight-only` and rejected invocations create none. Generated reports are local artifacts, not automatically approved Git candidates. Review sanitized reports before any later manual evidence publication. Source/contract hashes and applicable schema/lockfile/build hashes identify inputs; a hash is not proof that a build was fresh or all environments behave identically.

## Existing tools preserved

The PostgreSQL runner, collection, production modules, migrations and ADRs are unchanged. The Newman and cache runners now use exclusive ignored report directories; their assertions and owned-infrastructure cleanup remain unchanged. Neither writes to historical evidence paths. The cache probe measures HTTP cache with a positive control, not BFCache. Legacy `test:e2e` remains unapproved until database isolation is established; see README.

## Newman and cache report management

Run only after separate approval for the full isolated execution, with the existing build/dependency/binary prerequisites available:

```powershell
npm.cmd run test:postman -- --allow-test-writes
node scripts/run-postman-regression.cjs --serve --allow-test-writes
node test/security/sensitive-cache.browser.cjs
```

The last command starts the real Chrome/HTTPS cache probe and disposable PostgreSQL; it is **not** a preflight command. Do not run it merely to inspect report paths. Its existing binary overrides are listed above. Neither runner accepts an external database target or loads the project .env into its test backend. This reporting change adds no prerequisite certification for the cache runner.

Each invocation that reaches run setup allocates a new UUID directory under `.tmp/validation` before creating infrastructure. Missing Postman write consent or rejected CLI arguments create no report directory. Newman evidence-label flags remain accepted but no longer select historical output files. `--serve` saves a session/cleanup summary on exit; it does not claim the manual Postman Runner assertions were executed by the CLI.

The cache runner rejects the retired `QARYATI_CACHE_REPORT` override before creating infrastructure; remove that variable rather than supplying a delivery path. No report path override is supported. The final relative file location is printed as `New report: ...` after a successful save. A failed test run still retains its sanitized failure and cleanup summary in its own directory.

Existing output ancestors must be ordinary directories, not symlinks/junctions. Exclusive directory creation rejects a collision instead of reusing it. Report files are created with `wx`; existing files are never truncated. Resource cleanup happens before report writing, so a report-write failure cannot skip it. A partial file created by a failed write is removed, the run exits nonzero, and a generic message is printed. Existing reports and unrelated files are not removed. If allocation fails, no infrastructure starts and no report file is created. A force-kill or power loss can still prevent ordinary cleanup; inspect owned leftovers manually rather than deleting arbitrary directories.

Reports stay outside disposable infrastructure directories so normal cleanup preserves them. `.gitignore` already excludes `.tmp`; no automatic publication is performed. Review and separately approve any sanitized copy selected for delivery. Historical evidence is not modified.

### Filesystem-only reporting regression

```powershell
node --test test/security/report-output.test.cjs
```

These tests exercise both runners' reporting functions and failure-cleanup orchestration in a VM with simulated processes. They use only owned temporary filesystem fixtures: no PostgreSQL, HTTP server, Chrome or application startup. They do not replace real infrastructure regression and do not validate all platform ACL or concurrent same-user filesystem attacks.

The packaging-only work did not execute Chrome, PostgreSQL, Newman, cache, legacy E2E or full OpenAPI checks. Subsequent completed executions are listed separately in the [validation index](backend-validation-index.md); this documentation update does not rerun them. No generic evidence aggregator was added or rewritten.

## Report-management validation scope

The report-management update was checked with JavaScript syntax validation, formatting checks and 24 filesystem-only tests (12 per runner), including simulated run and report-write failures through the actual cleanup orchestration. The first sandboxed attempt could not create Windows junctions; the subsequent Windows run outside that restriction passed all 24 tests without skips. Junction tests require local filesystem permission to create those links; a permission failure is not a successful security check.

The report-management implementation itself ran filesystem-only checks, not PostgreSQL, Newman, Chrome or browser-cache regression. An earlier 2026-11-21 snapshot recorded Newman (124 requests / 812 assertions), Chrome/HTTPS (61 checks), HTTP cache (41 checks) and report-output safety (24 tests). The later access-session snapshot recorded Newman (132 requests / 855 assertions), Chrome/HTTPS (68 checks), HTTP cache (41 checks) and report-output safety (24 tests). The latest index-migration regression recorded 836 Jest tests, 175 isolated PostgreSQL tests and build success, without rerunning Newman, Chrome, cache or report-output tests. See the [validation index](backend-validation-index.md). This documentation update executes none of them. Each future infrastructure execution still requires explicit approval; historical fixed-path reports remain unchanged.

## Bounded authentication performance benchmark

See [Authentication and Access-Session Performance Validation](authentication-performance.md) for the existing-tool review, exact workloads, measured results and limitations. This is a separate opt-in local benchmark, not the village k6 script or legacy E2E test.

```powershell
npm.cmd run benchmark:auth:opt-in -- --preflight-only
npm.cmd run benchmark:auth:opt-in -- --allow-test-writes
```

The first command performs non-starting checks. The second creates its own loopback PostgreSQL cluster/backend and unique ignored report directory; keep the original qaryati database and team infrastructure out of this workflow. Login limits remain 5/60 seconds and the benchmark includes a real cooldown. No new dependencies or automatic CI load job are introduced.
