# Local backend delivery manifest

## Later integrated delivery scope — 23 November 2026

This manifest retains its original dated backend snapshot and historical counts. The current integrated worktree has a different scope: use [the integrated delivery manifest](final-integration-delivery.md), [current evidence](final-integration-evidence.md) and `delivery/current-file-inventory.md` (historical/deferred artifact, not included in this worktree). Do not stage this old file list as if it were a new 133-file approval. The intended submission branch needs explicit final approval and preservation of PR #19.

Snapshot: **2026-11-22**, after SQL comment restoration and approved isolated Docker/k6 preparation. No containers, migrations or load tests were executed. Source: read-only `git --no-optional-locks status --porcelain=v1 --untracked-files=all -z`. This is a classification of current local changes, **not a staging instruction, ownership reassignment, secret-scan certificate or approval to integrate/deploy**. No remote service was contacted. The list includes accumulated work from earlier phases, not only this cleanup.

Branch: `fix/diala-api-safety-and-documentation`. Status `M` means modified tracked file; `??` means untracked file. There are **184 content-change/untracked paths in the inventory: 38 modified and 146 untracked; 0 staged**. Directory-collapsed status counts differ from these expanded file counts. This manifest lists itself. Further local edits can make this snapshot stale.

## Restored historical SQL and raw status distinction

`src/database/migrations/sql/V1__create_tables.sql` now matches local HEAD byte-for-byte: exactly ten removed comments were restored, together with the original HEAD LF line endings. No executable SQL changed. Both working-tree and staged diffs for that path are empty. It is **not a changed migration to submit** and is intentionally absent from the changed-file inventory. The original SQL asset remains required in the repository/build.

At this verification, raw read-only Git status still reports that path as `M` despite identical content and empty diffs. Raw status therefore has **185 entries (39 modified flags, 146 untracked, 0 staged)**, whereas the content-change/untracked inventory has 184 paths. This discrepancy is recorded rather than hidden or treated as a schema change. No Git index refresh, staging or configuration write was performed to clear it. Recheck status/diff before future approved submission; the cause of the remaining status flag is not independently established here.

## Isolated Docker/k6 preparation - not execution evidence

`docker-isolated-validation.md` (historical/deferred artifact, not included in this worktree) adds separate Docker packaging, safety/fixture helpers and authenticated bounded k6 workloads. Existing Compose, AppModule and production behavior remain unchanged. Offline mocked-k6/safety tests passed 23 cases; full no-emit TypeScript validation passed. These are not new Jest/PostgreSQL/Newman/Chrome or performance results. Docker/k6 are absent from PATH; no engine, image build/download, container, migration or load execution occurred. Future execution/build/download/load requires separate approval. Stop-only cleanup retains containers/network; no destructive engine-resource removal is implemented or claimed.

## Review and delivery boundaries

- Include the required source and tests together after review. New untracked modules are necessary dependencies of existing modified source; omitting them can break a fresh clone. Path grouping does not establish sole authorship or that every diff has received team approval.
- Shared bootstrap, global guards/filter/middleware, package changes and build assets need a coordinated review. Existing package/lockfile changes are from earlier work; this documentation cleanup changed neither and installed nothing.
- New migration order is CreateAccessSessions1700000000002, then AddAuditRequestIdIndex1700000000003, after the two existing initial migrations. Include both required new migrations; never rewrite the historical ones. AppModule has migrationsRun=true: do not run it against the existing qaryati database before approval. Session cutover rejects old tokens; normal index creation can block writes. See [session rollback](access-session-management.md#deployment-retention-and-rollback) and [index deployment limits](auth-database-profiling.md#local-implementation-and-migration-validation).
- Existing validation/performance tools are source artifacts, not generated output. Their infrastructure-changing modes remain opt-in/isolated; including a script is not permission to execute it. Profiling/experiment tools are useful optional reproducibility deliverables, not required runtime code.
- Existing historical JSON evidence should be selected only after sanitization/provenance review. It must retain its dates and scope. The current [evidence index](backend-validation-index.md) distinguishes post-migration tests from earlier Newman/Chrome runs. No evidence file is changed, copied or published by this cleanup.
- Tests include mocked fixtures and separate real PostgreSQL integration. This list is not a claim that they all run in standard Jest or that new infrastructure tests ran today.

## Explicit exclusions and approval-only items

Do not submit `.env`, `.env.*.local`, runtime credentials/JWTs, populated Postman exports, browser profiles, TLS private keys, PostgreSQL data directories, logs, `.tmp/`, `dist/`, `node_modules/`, coverage or generated build caches. Most are already ignored; this document does not change ignore rules. The current changed file `docs/Pull Reques` is excluded and preserved in place. Qaryati_Traceability.xlsx is outside this change scope and must remain untouched. No new spreadsheet is added.

`.env.example` is a template, not the private .env. Its DB_PASSWORD uses the approved non-secret placeholder; actual credentials remain private. Shared-configuration review remains required. Keep the empty runtime credential fields in the existing Postman environment; synthetic invalid-token fixtures are not real access credentials. Do not publish ignored evidence wholesale to make local links work. Select sanitized report summaries only after explicit delivery approval.

## Expanded local change inventory

### Backend source

| Status | File                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| M      | [src/audit/audit.module.ts](../src/audit/audit.module.ts)                                                     |
| M      | [src/audit/audit.service.ts](../src/audit/audit.service.ts)                                                   |
| M      | [src/audit/entities/audit-log.entity.ts](../src/audit/entities/audit-log.entity.ts)                           |
| M      | [src/auth/auth.controller.ts](../src/auth/auth.controller.ts)                                                 |
| M      | [src/auth/auth.module.ts](../src/auth/auth.module.ts)                                                         |
| M      | [src/auth/auth.service.ts](../src/auth/auth.service.ts)                                                       |
| M      | [src/users/users.controller.ts](../src/users/users.controller.ts)                                             |
| M      | [src/users/users.module.ts](../src/users/users.module.ts)                                                     |
| M      | [src/users/users.service.ts](../src/users/users.service.ts)                                                   |
| M      | [src/verification/verification.service.ts](../src/verification/verification.service.ts)                       |
| ??     | [src/audit/audit-reader.service.ts](../src/audit/audit-reader.service.ts)                                     |
| ??     | [src/audit/audit.controller.ts](../src/audit/audit.controller.ts)                                             |
| ??     | [src/audit/dto/audit-query.dto.ts](../src/audit/dto/audit-query.dto.ts)                                       |
| ??     | [src/audit/dto/audit-timestamp.ts](../src/audit/dto/audit-timestamp.ts)                                       |
| ??     | [src/auth/access-token.service.ts](../src/auth/access-token.service.ts)                                       |
| ??     | [src/auth/browser-auth.config.ts](../src/auth/browser-auth.config.ts)                                         |
| ??     | [src/auth/browser-auth.controller.ts](../src/auth/browser-auth.controller.ts)                                 |
| ??     | [src/auth/browser-auth.policy.ts](../src/auth/browser-auth.policy.ts)                                         |
| ??     | [src/auth/browser-cookie.service.ts](../src/auth/browser-cookie.service.ts)                                   |
| ??     | [src/auth/browser-csrf.guard.ts](../src/auth/browser-csrf.guard.ts)                                           |
| ??     | [src/auth/csrf.service.ts](../src/auth/csrf.service.ts)                                                       |
| ??     | [src/auth/dummy-password-hash.ts](../src/auth/dummy-password-hash.ts)                                         |
| ??     | [src/auth/login-rate-limit.config.ts](../src/auth/login-rate-limit.config.ts)                                 |
| ??     | [src/auth/login-rate-limit.guard.ts](../src/auth/login-rate-limit.guard.ts)                                   |
| ??     | [src/auth/login-response.mapper.ts](../src/auth/login-response.mapper.ts)                                     |
| ??     | [src/auth/sensitive-response-cache.guard.ts](../src/auth/sensitive-response-cache.guard.ts)                   |
| ??     | [src/auth/sessions/access-session.module.ts](../src/auth/sessions/access-session.module.ts)                   |
| ??     | [src/auth/sessions/access-session.service.ts](../src/auth/sessions/access-session.service.ts)                 |
| ??     | [src/auth/sessions/entities/access-session.entity.ts](../src/auth/sessions/entities/access-session.entity.ts) |
| ??     | [src/documentation/swagger-shell.ts](../src/documentation/swagger-shell.ts)                                   |
| ??     | [src/documentation/swagger-theme.css](../src/documentation/swagger-theme.css)                                 |
| ??     | [src/documentation/swagger-ui.ts](../src/documentation/swagger-ui.ts)                                         |
| ??     | [src/users/dto/list-users-query.dto.ts](../src/users/dto/list-users-query.dto.ts)                             |

### Shared wiring and configuration - team review

| Status | File                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------- |
| M      | [.env.example](../.env.example)                                                                         |
| M      | [nest-cli.json](../nest-cli.json)                                                                       |
| M      | [package-lock.json](../package-lock.json)                                                               |
| M      | [package.json](../package.json)                                                                         |
| M      | [src/app.module.ts](../src/app.module.ts)                                                               |
| M      | [src/common/auth/jwt-auth.guard.ts](../src/common/auth/jwt-auth.guard.ts)                               |
| M      | [src/common/auth/roles.guard.ts](../src/common/auth/roles.guard.ts)                                     |
| M      | [src/common/context/request-context.ts](../src/common/context/request-context.ts)                       |
| M      | [src/common/errors/error-code.ts](../src/common/errors/error-code.ts)                                   |
| M      | [src/common/filters/http-exception.filter.ts](../src/common/filters/http-exception.filter.ts)           |
| M      | [src/common/middleware/request-id.middleware.ts](../src/common/middleware/request-id.middleware.ts)     |
| M      | [src/main.ts](../src/main.ts)                                                                           |
| ??     | [src/common/http/sensitive-response-cache.ts](../src/common/http/sensitive-response-cache.ts)           |
| ??     | [src/common/logging/common-logging.module.ts](../src/common/logging/common-logging.module.ts)           |
| ??     | [src/common/logging/operational-logger.service.ts](../src/common/logging/operational-logger.service.ts) |
| ??     | [src/common/logging/person2-operation.ts](../src/common/logging/person2-operation.ts)                   |
| ??     | [src/common/logging/request-completion.ts](../src/common/logging/request-completion.ts)                 |

### Migrations - coordinated deployment

| Status | File                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| ??     | [src/database/migrations/1700000000002-CreateAccessSessions.ts](../src/database/migrations/1700000000002-CreateAccessSessions.ts)     |
| ??     | [src/database/migrations/1700000000003-AddAuditRequestIdIndex.ts](../src/database/migrations/1700000000003-AddAuditRequestIdIndex.ts) |

### Isolated validation infrastructure - prepared only

| Status | File                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------- |
| ??     | `../.dockerignore` (historical/deferred artifact, not included in this worktree)                  |
| ??     | `../Dockerfile` (historical/deferred artifact, not included in this worktree)                     |
| ??     | `../docker-compose.isolated.yml` (historical/deferred artifact, not included in this worktree)    |
| ??     | `../docker/isolated-entrypoint.cjs` (historical/deferred artifact, not included in this worktree) |

### Tests and fixtures

| Status | File                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| M      | [postman/collection-safety.spec.ts](../postman/collection-safety.spec.ts)                                           |
| M      | [src/audit/audit.service.spec.ts](../src/audit/audit.service.spec.ts)                                               |
| M      | [src/auth/auth.service.spec.ts](../src/auth/auth.service.spec.ts)                                                   |
| M      | [src/common/filters/http-exception.filter.spec.ts](../src/common/filters/http-exception.filter.spec.ts)             |
| M      | [src/users/users.service.spec.ts](../src/users/users.service.spec.ts)                                               |
| M      | [src/verification/verification.service.spec.ts](../src/verification/verification.service.spec.ts)                   |
| M      | [tests/performance/villages-read.js](../tests/performance/villages-read.js)                                         |
| ??     | [postman/collection-quality.spec.ts](../postman/collection-quality.spec.ts)                                         |
| ??     | [src/audit/audit-reader.service.spec.ts](../src/audit/audit-reader.service.spec.ts)                                 |
| ??     | [src/audit/dto/audit-timestamp.spec.ts](../src/audit/dto/audit-timestamp.spec.ts)                                   |
| ??     | [src/auth/access-token.service.spec.ts](../src/auth/access-token.service.spec.ts)                                   |
| ??     | [src/auth/browser-security.spec.ts](../src/auth/browser-security.spec.ts)                                           |
| ??     | [src/auth/jwt-temporal.spec.ts](../src/auth/jwt-temporal.spec.ts)                                                   |
| ??     | [src/auth/login-rate-limit.spec.ts](../src/auth/login-rate-limit.spec.ts)                                           |
| ??     | [src/auth/login-response.mapper.spec.ts](../src/auth/login-response.mapper.spec.ts)                                 |
| ??     | [src/auth/login-timing.spec.ts](../src/auth/login-timing.spec.ts)                                                   |
| ??     | [src/auth/sessions/access-session.service.spec.ts](../src/auth/sessions/access-session.service.spec.ts)             |
| ??     | [src/common/http/sensitive-response-cache.spec.ts](../src/common/http/sensitive-response-cache.spec.ts)             |
| ??     | [src/common/logging/operational-logger.service.spec.ts](../src/common/logging/operational-logger.service.spec.ts)   |
| ??     | [src/common/logging/request-completion.spec.ts](../src/common/logging/request-completion.spec.ts)                   |
| ??     | [src/common/middleware/request-id.middleware.spec.ts](../src/common/middleware/request-id.middleware.spec.ts)       |
| ??     | [src/documentation/swagger-ui.spec.ts](../src/documentation/swagger-ui.spec.ts)                                     |
| ??     | [src/users/dto/list-users-query.dto.spec.ts](../src/users/dto/list-users-query.dto.spec.ts)                         |
| ??     | [src/users/last-active-admin.spec.ts](../src/users/last-active-admin.spec.ts)                                       |
| ??     | [src/users/users-pagination.spec.ts](../src/users/users-pagination.spec.ts)                                         |
| ??     | [test/helpers/access-session.stub.ts](../test/helpers/access-session.stub.ts)                                       |
| ??     | [test/integration/postgres-rollback.integration-spec.ts](../test/integration/postgres-rollback.integration-spec.ts) |
| ??     | [test/jest-rollback.json](../test/jest-rollback.json)                                                               |
| ??     | [test/security/audit-viewer.spec.ts](../test/security/audit-viewer.spec.ts)                                         |
| ??     | [test/security/auth-guards.spec.ts](../test/security/auth-guards.spec.ts)                                           |
| ??     | [test/security/auth-login-contract.spec.ts](../test/security/auth-login-contract.spec.ts)                           |
| ??     | [test/security/auth-performance.test.cjs](../test/security/auth-performance.test.cjs)                               |
| ??     | [test/security/browser-auth.spec.ts](../test/security/browser-auth.spec.ts)                                         |
| ??     | [test/security/database-profile.test.cjs](../test/security/database-profile.test.cjs)                               |
| ??     | `../test/security/docker-isolation.test.cjs` (historical/deferred artifact, not included in this worktree)          |
| ??     | [test/security/last-active-admin.spec.ts](../test/security/last-active-admin.spec.ts)                               |
| ??     | [test/security/operational-logging.spec.ts](../test/security/operational-logging.spec.ts)                           |
| ??     | [test/security/report-output.test.cjs](../test/security/report-output.test.cjs)                                     |
| ??     | [test/security/sensitive-cache.browser.cjs](../test/security/sensitive-cache.browser.cjs)                           |
| ??     | [test/security/sensitive-response-cache.spec.ts](../test/security/sensitive-response-cache.spec.ts)                 |
| ??     | [test/security/users-pagination.spec.ts](../test/security/users-pagination.spec.ts)                                 |
| ??     | `../tests/performance/helpers/isolated-runtime.js` (historical/deferred artifact, not included in this worktree)    |
| ??     | `../tests/performance/users-write.js` (historical/deferred artifact, not included in this worktree)                 |

### Validation and performance tools

| Status | File                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------ |
| ??     | `../scripts/docker-isolation.cjs` (historical/deferred artifact, not included in this worktree)        |
| ??     | [scripts/experiment-audit-request-index.cjs](../scripts/experiment-audit-request-index.cjs)            |
| ??     | [scripts/fixtures/openapi-3.0-meta-schema.json](../scripts/fixtures/openapi-3.0-meta-schema.json)      |
| ??     | [scripts/profile-auth-database.cjs](../scripts/profile-auth-database.cjs)                              |
| ??     | [scripts/run-auth-performance.cjs](../scripts/run-auth-performance.cjs)                                |
| ??     | [scripts/run-chrome-security.cjs](../scripts/run-chrome-security.cjs)                                  |
| ??     | `../scripts/run-docker-isolated.cjs` (historical/deferred artifact, not included in this worktree)     |
| ??     | [scripts/run-postgres-rollback.cjs](../scripts/run-postgres-rollback.cjs)                              |
| ??     | [scripts/run-postman-regression.cjs](../scripts/run-postman-regression.cjs)                            |
| ??     | `../scripts/seed-isolated-load-data.cjs` (historical/deferred artifact, not included in this worktree) |
| ??     | [scripts/validate-openapi.cjs](../scripts/validate-openapi.cjs)                                        |

### Current documentation and contracts

| Status | File                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| M      | [README.md](../README.md)                                                                                     |
| M      | [docs/authentication-authorization-verification.md](../docs/authentication-authorization-verification.md)     |
| M      | [docs/authentication-users-verification-api.md](../docs/authentication-users-verification-api.md)             |
| M      | [docs/authentication-users-verification.openapi.json](../docs/authentication-users-verification.openapi.json) |
| M      | [docs/decisions.md](../docs/decisions.md)                                                                     |
| M      | [docs/erd.md](../docs/erd.md)                                                                                 |
| M      | [docs/postman-test-safety.md](../docs/postman-test-safety.md)                                                 |
| M      | [postman/Qaryati_API_Tests.postman_collection.json](../postman/Qaryati_API_Tests.postman_collection.json)     |
| M      | [postman/Qaryati_Local.postman_environment.json](../postman/Qaryati_Local.postman_environment.json)           |
| ??     | [docs/access-session-management.md](../docs/access-session-management.md)                                     |
| ??     | [docs/adr/009-dual-authentication-transports.md](../docs/adr/009-dual-authentication-transports.md)           |
| ??     | [docs/adr/010-browser-cookie-csrf-origin.md](../docs/adr/010-browser-cookie-csrf-origin.md)                   |
| ??     | [docs/adr/011-browser-session-lifecycle.md](../docs/adr/011-browser-session-lifecycle.md)                     |
| ??     | [docs/advanced-auth-security-validation.md](../docs/advanced-auth-security-validation.md)                     |
| ??     | [docs/audit-log-viewer.md](../docs/audit-log-viewer.md)                                                       |
| ??     | [docs/audit-request-id-index-experiment.md](../docs/audit-request-id-index-experiment.md)                     |
| ??     | [docs/auth-database-profiling.md](../docs/auth-database-profiling.md)                                         |
| ??     | [docs/authentication-architecture.md](../docs/authentication-architecture.md)                                 |
| ??     | [docs/authentication-performance.md](../docs/authentication-performance.md)                                   |
| ??     | [docs/backend-delivery-manifest.md](../docs/backend-delivery-manifest.md)                                     |
| ??     | [docs/diala-backend-contribution.md](../docs/diala-backend-contribution.md)                                   |
| ??     | [docs/diala-source-comment-inventory.md](../docs/diala-source-comment-inventory.md)                           |
| ??     | [docs/backend-security-validation.md](../docs/backend-security-validation.md)                                 |
| ??     | [docs/backend-validation-index.md](../docs/backend-validation-index.md)                                       |
| ??     | [docs/browser-auth-security-evidence.md](../docs/browser-auth-security-evidence.md)                           |
| ??     | `../docs/docker-isolated-validation.md` (historical/deferred artifact, not included in this worktree)         |
| ??     | [docs/final-security-validation.md](../docs/final-security-validation.md)                                     |
| ??     | [docs/jwt-temporal-validation.md](../docs/jwt-temporal-validation.md)                                         |
| ??     | [docs/login-timing-mitigation.md](../docs/login-timing-mitigation.md)                                         |
| ??     | [docs/operational-logging.md](../docs/operational-logging.md)                                                 |
| ??     | [docs/security-threat-model.md](../docs/security-threat-model.md)                                             |
| ??     | [docs/swagger-discussion-demo.md](../docs/swagger-discussion-demo.md)                                         |
| ??     | [docs/testing-reproducibility.md](../docs/testing-reproducibility.md)                                         |
| ??     | [docs/users-pagination.md](../docs/users-pagination.md)                                                       |
| ??     | [docs/verification-data-integrity.md](../docs/verification-data-integrity.md)                                 |

### Historical evidence - optional sanitized selection

| Status | File                                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| ??     | `../docs/audit-viewer-validation-results.json` (historical/deferred artifact, not included in this worktree)                            |
| ??     | `../docs/backend-security-results.json` (historical/deferred artifact, not included in this worktree)                                   |
| ??     | `../docs/browser-auth-documentation-validation.json` (historical/deferred artifact, not included in this worktree)                      |
| ??     | `../docs/evidence/final-security-validation/chrome-cache-results.json` (historical/deferred artifact, not included in this worktree)    |
| ??     | `../docs/evidence/final-security-validation/chrome-security-results.json` (historical/deferred artifact, not included in this worktree) |
| ??     | `../docs/evidence/final-security-validation/jest-results.json` (historical/deferred artifact, not included in this worktree)            |
| ??     | `../docs/evidence/final-security-validation/newman-results.json` (historical/deferred artifact, not included in this worktree)          |
| ??     | `../docs/evidence/final-security-validation/openapi-results.json` (historical/deferred artifact, not included in this worktree)         |
| ??     | `../docs/evidence/final-security-validation/postgres-results.json` (historical/deferred artifact, not included in this worktree)        |
| ??     | `../docs/evidence/final-security-validation/validation-summary.json` (historical/deferred artifact, not included in this worktree)      |
| ??     | `../docs/evidence/jwt-temporal/chrome-security-results.json` (historical/deferred artifact, not included in this worktree)              |
| ??     | `../docs/evidence/jwt-temporal/jest-results.json` (historical/deferred artifact, not included in this worktree)                         |
| ??     | `../docs/evidence/jwt-temporal/newman-results.json` (historical/deferred artifact, not included in this worktree)                       |
| ??     | `../docs/evidence/jwt-temporal/openapi-results.json` (historical/deferred artifact, not included in this worktree)                      |
| ??     | `../docs/evidence/jwt-temporal/postgres-results.json` (historical/deferred artifact, not included in this worktree)                     |
| ??     | `../docs/evidence/jwt-temporal/validation-summary.json` (historical/deferred artifact, not included in this worktree)                   |
| ??     | `../docs/evidence/login-timing/chrome-security-results.json` (historical/deferred artifact, not included in this worktree)              |
| ??     | `../docs/evidence/login-timing/jest-results.json` (historical/deferred artifact, not included in this worktree)                         |
| ??     | `../docs/evidence/login-timing/newman-results.json` (historical/deferred artifact, not included in this worktree)                       |
| ??     | `../docs/evidence/login-timing/openapi-results.json` (historical/deferred artifact, not included in this worktree)                      |
| ??     | `../docs/evidence/login-timing/postgres-results.json` (historical/deferred artifact, not included in this worktree)                     |
| ??     | `../docs/evidence/login-timing/validation-summary.json` (historical/deferred artifact, not included in this worktree)                   |
| ??     | `../docs/evidence/task6-phase-d/phase-d-browser-results.json` (historical/deferred artifact, not included in this worktree)             |
| ??     | `../docs/evidence/task6-phase-d/phase-d-regression-results.json` (historical/deferred artifact, not included in this worktree)          |
| ??     | `../docs/evidence/task6-phase-d/phase-d-validation-report.json` (historical/deferred artifact, not included in this worktree)           |
| ??     | `../docs/evidence/users-pagination/jest-results.json` (historical/deferred artifact, not included in this worktree)                     |
| ??     | `../docs/evidence/users-pagination/newman-results.json` (historical/deferred artifact, not included in this worktree)                   |
| ??     | `../docs/evidence/users-pagination/openapi-results.json` (historical/deferred artifact, not included in this worktree)                  |
| ??     | `../docs/evidence/users-pagination/postgres-results.json` (historical/deferred artifact, not included in this worktree)                 |
| ??     | `../docs/evidence/users-pagination/validation-summary.json` (historical/deferred artifact, not included in this worktree)               |
| ??     | `../docs/evidence/verification-integrity/bigint-reproduction.json` (historical/deferred artifact, not included in this worktree)        |
| ??     | `../docs/evidence/verification-integrity/chrome-security-results.json` (historical/deferred artifact, not included in this worktree)    |
| ??     | `../docs/evidence/verification-integrity/jest-results.json` (historical/deferred artifact, not included in this worktree)               |
| ??     | `../docs/evidence/verification-integrity/newman-results.json` (historical/deferred artifact, not included in this worktree)             |
| ??     | `../docs/evidence/verification-integrity/openapi-results.json` (historical/deferred artifact, not included in this worktree)            |
| ??     | `../docs/evidence/verification-integrity/postgres-results.json` (historical/deferred artifact, not included in this worktree)           |
| ??     | `../docs/evidence/verification-integrity/validation-summary.json` (historical/deferred artifact, not included in this worktree)         |
| ??     | `../docs/postman-automated-regression-results.json` (historical/deferred artifact, not included in this worktree)                       |

### Exclude from submission

| Status | File                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| ??     | `../docs/Pull Reques` (historical/deferred artifact, not included in this worktree) |

## Claims requiring independent review

This inventory does not verify remote main freshness, GitHub branch/PR history, team acceptance, deployment migration state, production HTTPS/proxies/secrets, all-instances token cutover, disaster recovery, cross-browser behavior or instructor acceptance of a custom load tool. No database/remote checks were performed. Documentation formatting and source/report consistency do not establish production behavior or independently reproduce historical measurements.

The latest saved backend regression is 836 Jest tests / 44 suites, 175 isolated PostgreSQL tests and build success. Earlier registered-session Newman (132 requests / 855 assertions), Chrome/HTTPS (68 checks) and cache (41 checks) were **not rerun after the latest Audit index migration**. Keep historical artifacts separate and accurately labelled.

Earlier reconciliation restored ten SQL comments and HEAD line endings; the historical asset remains HEAD-identical, not a migration change to deliver. Subsequent approved preparation adds isolated Docker/test infrastructure and documentation, and updates the village load script to the existing API contract. Production source, original shared Compose/configuration, executable migrations, entities, dependencies, historical evidence and actual credentials remain unchanged. The Git index remains unchanged. No git add/commit/push/merge/rebase/pull/fetch, remote branch or Pull Request operation is authorized by this manifest. Stop for explicit approval before any such action.

## Individual contribution explanation and comment review

Include [Diala Samer Bakeer’s backend contribution](diala-backend-contribution.md) and its [source comment inventory](diala-source-comment-inventory.md) as current documentation deliverables. Neither is runtime code or historical execution evidence. The latest comment-only validation passed TypeScript, Build, 24 report-output checks and 212 targeted Jest tests; no database, browser, Docker or k6 execution occurred.

## Proposed focused core PR selection

The expanded inventory is not an instruction to include every row. The proposed core contains **133 files**, selected from the **184** content-change/untracked paths: exclude the **38** rows under Historical evidence, the **12** deferred Docker/k6 paths below and `docs/Pull Reques` (**1**). The HEAD-equivalent historical V1 SQL is outside these 184 paths. No excluded file is automatically promoted into the core.

| Inventory group                     | Core files | Deferred / optional / excluded |
| ----------------------------------- | ---------: | -----------------------------: |
| Backend source                      |         33 |                              0 |
| Shared wiring and configuration     |         17 |                              0 |
| New migrations                      |          2 |                              0 |
| Isolated validation infrastructure  |          0 |                              4 |
| Tests and fixtures                  |         39 |                              4 |
| Validation and performance tools    |          8 |                              3 |
| Current documentation and contracts |         34 |                              1 |
| Historical evidence                 |          0 |                             38 |
| Excluded accidental file            |          0 |                              1 |
| Total                               |    **133** |                         **51** |

Deferred Docker/k6 files (separate future review; execution remains unverified):

- `.dockerignore`
- `Dockerfile`
- `docker-compose.isolated.yml`
- `docker/isolated-entrypoint.cjs`
- `scripts/docker-isolation.cjs`
- `scripts/run-docker-isolated.cjs`
- `scripts/seed-isolated-load-data.cjs`
- `test/security/docker-isolation.test.cjs`
- `tests/performance/helpers/isolated-runtime.js`
- `tests/performance/users-write.js`
- `tests/performance/villages-read.js`
- `docs/docker-isolated-validation.md`

All other expanded-table rows constitute the exact proposed core selection. Shared wiring, README/ERD/decision edits, Last Active Admin behavior and both migrations still require appropriate team review. Migrations are source deliverables, not authorization to apply them. New sessions reject legacy unregistered JWTs; deployment/cutover and rollback must be coordinated. The 38 historical report files remain optional and are not required to make local-only evidence references clickable.
