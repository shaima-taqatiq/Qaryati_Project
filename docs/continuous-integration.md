# Qaryati continuous integration

Developer: **Diala Samer Bakeer**

## Scope

The workflow `.github/workflows/qaryati-ci.yml` checks pull requests targeting `main`, pushes to `main` or `feature/diala-ci`, and explicit manual dispatches. It does not deploy, merge, create accounts or access the persistent local installation. This is separate bonus engineering work; the previously submitted implementation and evidence remain unchanged.

Two required-by-design jobs fail normally when a command fails. No `continue-on-error`, test-count substitution or `--passWithNoTests` is used:

| Job                         | Executed checks                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows application quality | Locked root/frontend installs, strict backend TypeScript, both production builds, complete standard Jest suite, report-output tests and compiled OpenAPI validation |
| Ubuntu PostgreSQL integrity | Locked root install, backend build, installed PostgreSQL binary verification and the existing isolated rollback/security regression runner                          |

Node24.21.0 matches the recorded local validation runtime. Official checkout/setup-node actions are pinned by full release commit SHA. Dependency changes are not performed: `npm ci` uses the existing lockfiles. A changed hosted image or missing PostgreSQL binary causes a preflight failure rather than an unsafe fallback. The first hosted run must verify the Linux path/permission behavior; previous Windows database results do not prove Linux execution.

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

## Local preparation validation — 27 November 2026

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

Before treating CI as delivered bonus evidence, obtain separate approval to commit/push the workflow, confirm the PR run's actual status and counts, and link that run. Local preparation is complete; GitHub execution and any repository-owner approval/billing/branch-protection settings are not claimed complete.

## CI branch integration

PR #19 was already merged before this bonus delivery. This work is based on current `origin/main` at `ddc36f6a1f4725dcc649ac0201fc6ebed5541e65`, on the independent `feature/diala-ci` branch. Only the workflow and this document are changed. Existing application modules, migrations, manifests and tests are preserved, including teammates' merged contributions. Historical local preparation counts below must not be substituted for this newer merged-project execution.

## Ubuntu startup diagnosis and bounded CI correction

The first hosted runs failed before any integration test: PostgreSQL attempted to create `/var/run/postgresql/.s.PGSQL.<ephemeral-port>.lock` and received `Permission denied`. The original runner suppresses server stderr, so a workflow-only executable adapter exposed the startup diagnostic in the job log. It then supplies PostgreSQL's `-k` option with a private0700 socket directory under `RUNNER_TEMP`. The actual installed binary is executed; initdb/pg_ctl remain direct symlinks to installed tools. No application runner, test, database identity check, password policy or timeout is changed. No sudo, system-directory permission expansion or existing PostgreSQL service is used. The adapter ends with exec, preserving process ownership and shutdown behavior. TCP remains loopback-only and SCRAM-protected. A failed job prints classified PostgreSQL startup errors only; no raw artifact is uploaded.

Initial failed runs are retained as evidence rather than hidden or relabeled. Final results are recorded only after both hosted jobs complete successfully.
