# Qaryati continuous integration

Developer: **Diala Samer Bakeer**

## Scope

The workflow `.github/workflows/qaryati-ci.yml` checks pull requests targeting `main`, pushes to `main` or `feature/diala-ci`, and explicit manual dispatches. It does not deploy, merge, create accounts or access the persistent local installation. This is a separate engineering contribution; the previously submitted implementation and evidence remain unchanged.

Two required-by-design jobs fail normally when a command fails. No `continue-on-error`, test-count substitution or `--passWithNoTests` is used:

| Job                         | Executed checks                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows application quality | Locked root/frontend installs, strict backend TypeScript, both production builds, complete standard Jest suite, report-output tests and compiled OpenAPI validation |
| Ubuntu PostgreSQL integrity | Locked root install, backend build, installed PostgreSQL binary verification and the existing isolated rollback/security regression runner                          |

Node24.21.0 matches the recorded local validation runtime. Official checkout/setup-node actions are pinned by full release commit SHA. Dependency changes are not performed: `npm ci` uses the existing lockfiles. A changed hosted image or missing PostgreSQL binary causes a preflight failure rather than an unsafe fallback. The first hosted run exposed a Linux socket-permission difference; the workflow-only correction and actual successful Ubuntu execution are recorded below. Historical Windows results were not used as proof of Linux execution.

## Security and database isolation

- Workflow token permissions are `contents: read`; checkout does not persist credentials. No repository/environment secrets, OIDC, self-hosted runner or `pull_request_target` is used.
- Hosted machines are disposable. No application's DB connection configuration is supplied. The PostgreSQL job invokes `scripts/run-postgres-rollback.cjs`, which creates its own cluster, chooses a loopback port, generates disposable credentials, verifies the physical data directory before database creation, and requires a dedicated disposable database identity before migrations/tests.
- It does not use a service container or a pre-existing database. PostgreSQL binaries are located with `pg_config`; an unavailable tool fails before the owned runner starts. No database software is installed locally by adding this workflow.
- Normal application startup and unsafe legacy `test:e2e` are not invoked. The database-independent job does not import the application database configuration as an application startup.
- No raw JSON reports, browser traces, populated environments, coverage bundles or database files are uploaded. This avoids publishing sensitive failure diagnostics or the known k6 legacy `setup_data` export. GitHub's ordinary job console remains visible according to repository permissions; it is not a secret store.
- Browser/HTTPS, Windows ACL/bootstrap, interactive demonstrations, Newman and k6 are not silently claimed as CI coverage. Their existing dated local evidence remains separate. No security control is relaxed to accommodate automation.

## Reproduction and evidence

From an installed checkout, the quality commands are:

```powershell
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm.cmd run build
npm.cmd run build --prefix frontend
npm.cmd test -- --runInBand
node --test test/security/report-output.test.cjs
npm.cmd run validate:openapi
```

The database job uses `npm run test:rollback` only through the existing owned-cluster safeguards. Do not substitute `npm start`, `migration:run` or the legacy E2E command against developer settings.

The local preparation does not constitute a successful GitHub Actions execution. After separate commit/push approval, inspect both job results for the exact PR commit and preserve the Actions run URL and actual counts as CI evidence. A first-run failure must be diagnosed without weakening the application or claiming old local results as current CI results. Requiring these checks through branch protection is a repository-owner decision and is not changed by this workflow.

## References

- [GitHub: building and testing Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)
- [Official setup-node action](https://github.com/actions/setup-node)
- [Existing isolated testing safeguards](testing-reproducibility.md)
- [Previously executed integration evidence](final-integration-evidence.md)

## Local preparation validation â€” 27 November 2026

Executed locally after adding these two files:

- Workflow YAML parsing and structural checks: PASS (triggers, full-SHA actions, read-only permissions, no secret references/artifact upload/deployment).
- Backend TypeScript and production build: PASS.
- Complete Jest: **1456 passed, 62 suites, zero failures/skips**.
- Report-output tests: **24 passed, zero failures/skips**.
- Frontend locked dependency installation and production build: PASS. The initial attempt failed because this submission worktree had no installed frontend Vite dependencies; `npm ci --prefix frontend --no-audit --no-fund` restored the existing lockfile dependencies without changing package manifests. No application fix was needed.
- OpenAPI: **16 operations**, 165 examples, 96 response cache policies; PASS.
- Workflow/document formatting and local document links: PASS.

Local logs remain ignored under `.tmp/validation/qaryati-ci-preparation-aa21ef29c20f45adb9b89de89bcc7cb0/`; they are not uploaded by this workflow. No application/database code, migrations, lockfiles or historical evidence was modified. No persistent database was accessed. PostgreSQL regression was not repeated on Windows merely to claim Linux validation: the first GitHub Ubuntu execution remains pending.

The hosted Ubuntu24.04 image documents PostgreSQL tools as installed. This workflow does **not** start that image's default PostgreSQL service; it uses only the binary directory and lets the existing runner create its own verified cluster. See [the official runner image inventory](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md). Hosted images evolve, so the binary preflight deliberately fails if assumptions cease to hold.

Before treating CI as delivered engineering evidence, obtain separate approval to commit/push the workflow, confirm the PR run's actual status and counts, and link that run. This paragraph records the initial preparation boundary. Actual successful hosted execution is recorded below; repository-owner branch-protection settings remain outside this change.

## CI branch integration

PR #19 was already merged before this CI contribution. This work is based on current `origin/main` at `ddc36f6a1f4725dcc649ac0201fc6ebed5541e65`, on the independent `feature/diala-ci` branch. The initial CI delivery changed only the workflow and this document. The approved documentation follow-up also updates README.md and docs/authentication-users-verification-api.md; no application or test file is changed. Existing application modules, migrations, manifests and tests are preserved, including teammates' merged contributions. Historical local preparation counts above must not be substituted for this newer merged-project execution.

## Ubuntu startup diagnosis and bounded CI correction

The first hosted runs failed before any integration test: PostgreSQL attempted to create `/var/run/postgresql/.s.PGSQL.<ephemeral-port>.lock` and received `Permission denied`. The original runner suppresses server stderr, so a workflow-only executable adapter exposed the startup diagnostic in the job log. It then supplies PostgreSQL's `-k` option with a private0700 socket directory under `RUNNER_TEMP`. The actual installed binary is executed; initdb/pg_ctl remain direct symlinks to installed tools. No application runner, test, database identity check, password policy or timeout is changed. No sudo, system-directory permission expansion or existing PostgreSQL service is used. The adapter ends with exec, preserving process ownership and shutdown behavior. TCP remains loopback-only and SCRAM-protected. A failed job prints classified PostgreSQL startup errors only; no raw artifact is uploaded.

Initial failed runs are retained as evidence rather than hidden or relabeled. Final results are recorded only after both hosted jobs complete successfully.

## Actual GitHub Actions evidence â€” 27 November 2026

The latest verified documentation commit `a868a27287052b8f1f3d558eef35209323c2fe93` completed both jobs successfully:

- [PR validation run 45968905320](https://github.com/shaima-taqatiq/Qaryati_Project/actions/runs/45968905320): **success**.
- [Push validation run 45968893126](https://github.com/shaima-taqatiq/Qaryati_Project/actions/runs/45968893126): **success**.

These links identify that verified commit, not a claim that a later documentation commit has already executed. Inspect PR #24 checks for subsequent commits. The counts below also match this verified execution. Earlier successful execution is retained as historical evidence:

Both jobs completed successfully on commit `11b67a3e3b3392640b593c603b7e2a418286cbe4`, with the unchanged existing application/tests from merged main `ddc36f6`:

- [PR validation run 45967835601](https://github.com/shaima-taqatiq/Qaryati_Project/actions/runs/45967835601): **success**.
- [Push validation run 45967826235](https://github.com/shaima-taqatiq/Qaryati_Project/actions/runs/45967826235): **success**.
- [Independent CI review PR #24](https://github.com/shaima-taqatiq/Qaryati_Project/pull/24): targets main; no merge performed.

| Hosted check                                       | Actual outcome                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Windows Node24.21.0, locked root/frontend installs | PASS                                                                                       |
| Backend TypeScript                                 | PASS                                                                                       |
| Backend production build                           | PASS                                                                                       |
| Frontend TypeScript and production build           | PASS                                                                                       |
| Complete Jest on merged project                    | **1745 tests /73 suites passed**, zero failures/skips                                      |
| Report-output validation                           | **24 passed**, zero failures/skips                                                         |
| Compiled OpenAPI/controller match                  | **16 operations**, 165 examples, 96 cache policies; PASS                                   |
| Ubuntu24.04 PostgreSQL16.16                        | **175 integration tests passed**, zero failures/skips                                      |
| Owned PostgreSQL teardown                          | Stopped, temporary files removed, preserved files unchanged; no shared database connection |
| Tracked-source immutability check                  | PASS in both jobs                                                                          |

The failure-only startup diagnostic step is skipped on successful runs; no test or required validation step was skipped. The earlier unsuccessful runs are retained, e.g. [initial PR run](https://github.com/shaima-taqatiq/Qaryati_Project/actions/runs/45967281466), followed by diagnostic run45967648155. Their real cause was the system socket directory, not an application defect. No test assertion was removed or weakened and no timeout was increased. Final jobs succeeded after using an owned private socket directory, without changing any application/test/runner file.

Only aggregate counts and public run links are recorded here; no raw logs, disposable credentials, database data, populated client environments or k6 exports are included. The full Jest count belongs to the merged team project, not a claim that every test was authored individually by Diala Samer Bakeer. The earlier1456-test preparation count remains historical. Local rerun on the merged project also passed1745 tests/73 suites, both builds, OpenAPI and24 report-output tests.

### Individual requirements cross-check

The official course requirements (authentication/permissions/auditable changes/security and configuration; pages3â€“4) and the existing team traceability map the following directly to this contribution. Their implementations are unchanged from the approved submitted backend. CI adds repeatable checks, not substitute functionality or new completion claims.

| Requirement / feature | Existing implementation                                                                                   | Evidence checked                                                                                        | Status                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| R16 / F16             | `src/common/auth/jwt-auth.guard.ts:99`, `src/common/auth/roles.guard.ts:14`, controller role policies     | Current-account role/status enforcement; HTTP security, unit and PostgreSQL regression                  | COMPLETE within assigned scope          |
| R17 / F17             | `src/audit/audit.service.ts:22`, Users/Verification transactions, AuditReader allowlist                   | Actor/target/before-after/correlation and rollback tests                                                | COMPLETE                                |
| R18 / F15             | `src/auth/auth.service.ts:45`, `src/auth/access-token.service.ts`, registered sessions                    | Argon2id, strict JWT, current-session validation and disabled-account rejection                         | COMPLETE                                |
| R32                   | `.gitignore`, safe environment example, private runtime and `docs/delivery/traceability-r32-closure.json` | Previously approved sanitized delivery; this workflow introduces no secret and uploads no raw artifacts | Reviewed delivery; Docker credential usage confirmation pending |
| F19 / R26             | `src/common/logging/operational-logger.service.ts:54`, request context/completion                         | Structured schema, correlation, redaction and output-failure tests in Jest                              | COMPLETE                                |
| F22 / R26             | `src/auth/login-rate-limit.config.ts:26`, BrowserAuthConfig, CORS in main                                 | Shared login budget, isolated relaxation gates, Origin/CSRF/CORS/security cases                         | COMPLETE for documented local/API scope |

The original external workbook is not edited by CI. Current traceability and R32 closure remain in the submitted repository. Feature IDs follow the original traceability: F15 = JWT & Argon2id, F16 = RBAC, F17 = Audit Logging, F19 = Structured Logging, and F22 = Security Configuration. R32 is not a blanket certification that every historical configuration value is non-sensitive: a published Docker development password also appears in historical environment examples. Its actual use must be confirmed with the Docker owner; no credential value is reproduced here. If used in a real environment, coordinate authorized credential rotation. No Docker configuration, credentials or Git history are changed by this documentation. No new mandatory individual programming gap was found in this cross-check. Public deployment certification, complete Docker/team workloads, all-browser validation and shared merge approval are not established by these two jobs. Historical browser/Newman/k6 evidence remains separate; those suites are not silently advertised as executed by CI.

All CI commits use the authorized author and committer **Diala Bakeer <s12219578@stu.najah.edu>**, associated with GitHub account `dialabakeer`; prior authorship/global Git settings are preserved. The original worktree and verified copies of the two initial files remain untouched.

## Expanded Project-Wide CI — November 30, 2026

**Contributor:** Diala Samer Bakeer

**Branch:** `feature/diala-ci`

**Pull Request:** #24

### Pipeline Scope

The CI workflow was synchronized with the latest team main branch and expanded to cover five job definitions, producing eight execution jobs.

| CI Job | Validation Scope |
|---|---|
| Application Quality | Backend and frontend builds, TypeScript, Jest, coverage, security tests and OpenAPI |
| PostgreSQL Integrity | Isolated transaction, rollback and security regression |
| Backend Integration | HTTP E2E, population, geography and history |
| Docker Integration | Container builds, migrations, disposable administrator, core and extended module tests, persistence |
| Postman Regression | HTTP requests, authentication, authorization and audit verification |

### Latest Local Validation

- Jest: 2,585 tests passed across 92 test suites.
- Backend build: PASS.
- Frontend build: PASS.
- Authentication OpenAPI: 16 operations validated.
- Project-wide API contracts: 84 implemented, 84 documented and 84 matched.
- Village Postman preview: 22 requests planned.
- Workflow YAML parsing: PASS.

### Code Coverage

| Metric | Coverage |
|---|---:|
| Statements | 89.62% |
| Branches | 83.60% |
| Functions | 86.36% |
| Lines | 90.07% |

### Security and Isolation

The expanded pipeline uses temporary PostgreSQL environments, disposable credentials, explicit test-write authorization and database identity verification. Raw test reports and credentials are not uploaded as artifacts.

The Docker job includes temporary environment cleanup. The Postman regression preserves the existing login rate-limiting policy.

No application business logic was modified as part of this CI expansion.

### Limitations and Verification Status

The standalone Village Postman collection is currently included in preview mode only. Full execution requires additional portability and report-output improvements.

Production deployment and complete browser-based frontend integration are outside the current automated pipeline scope.

### Hosted CI Verification

The expanded project-wide CI successfully passed all
16 GitHub Actions checks at commit `2868413`.

### Final CI Improvements

- Removed temporary Windows ACL diagnostic steps.
- Retained the deterministic Windows ACL test fixture.
- Added an automated project-wide CI summary.
- Configured the summary to report actual job results
  and fail when any required validation is unsuccessful.
- Preserved database isolation and security controls.

The final workflow contains six job definitions,
producing nine execution jobs per workflow run.

Hosted verification passed all 18 GitHub Actions checks at commit 52556d3.
No application business logic was modified.
### Automated Performance Regression

The CI pipeline now includes an isolated k6 performance regression job.

- k6 version: 2.4.0.
- Read smoke: 30 seconds, 30 completed iterations locally.
- Read endpoint coverage: 6/6.
- Authenticated writes: 50/50 completed workflows.
- Concurrent virtual users for writes: 5.
- Interrupted iterations: 0.
- Write workload execution time: approximately 0.9 seconds locally.
- Per-operation P95 threshold: below 1000 ms.
- Database isolation and resource cleanup: PASS.
- Local performance validation: PASS.
- GitHub-hosted performance validation: PASS. All 20 checks passed on push and pull_request at commit 8d1d1f1.

The pipeline now contains seven job definitions producing
ten execution jobs per workflow run.

Full sustained-load benchmarks remain available for manual execution.
These results do not represent production performance guarantees.

No application business logic or original database was modified.

### Final Windows PostgreSQL CI Verification

- Verified commit: 8d1d1f1.
- GitHub Actions: 20/20 successful checks, zero failures.
- Windows PostgreSQL startup corrected using pg_ctl instead of direct postgres.exe execution.
- Local authenticated read validation: 7/7 checks passed, 30/30 iterations.
- Local authenticated write validation: 8/8 checks passed, 50/50 iterations across 5 virtual users.
- Both isolated PostgreSQL instances stopped successfully and temporary directories were removed.
- No application business logic, production database or security policy was modified.
- Independent browser integration: PASS (18/18 Chrome tests, 1/1 persistence restart test, 15/15 validation checks). All isolated resources cleaned successfully.
- Credits navigation failed once and passed on rerun without code changes; a potential timing issue remains.
- The optional P3 browser mode remains incompatible with the relaxed login database naming guard. The independent browser runner and CI k6 modes passed without weakening security.
