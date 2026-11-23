# Source comment review inventory

Developer: **Diala Samer Bakeer**

Reviewed: 2026-11-22. This is a comment-only review, not an ownership reassignment. The inventory covers authentication, users, verification, audit, supporting security/common code, Swagger tooling, tests, and local validation/load tools. Shared support files are reviewed only for the contribution-related behavior. Entities and configuration files are read-only; migrations, teammate business modules, JSON configuration, documentation history and SQL are excluded from editing. Five redundant comment tokens were removed from five files.

Every remaining comment is listed below; files with none are included explicitly. Comments describing security boundaries, data precision, concurrency and test limitations are intentionally retained. No executable code was changed.

## `src/auth/access-token.service.spec.ts`

No remaining comments.

## `src/auth/access-token.service.ts`

- [Line 70](../src/auth/access-token.service.ts#L70): `// Fail closed if an upstream caller ever supplies a numeric/rounded ID.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.

## `src/auth/auth.controller.ts`

No remaining comments.

## `src/auth/auth.module.ts`

No remaining comments.

## `src/auth/auth.service.spec.ts`

No remaining comments.

## `src/auth/auth.service.ts`

- [Line 51](../src/auth/auth.service.ts#L51): `// One expensive verification even for missing/disabled accounts. A dummy` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 52](../src/auth/auth.service.ts#L52): `// match must never authenticate a nonexistent account. Operational errors` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 53](../src/auth/auth.service.ts#L53): `// intentionally propagate to the existing sanitized exception filter.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/auth/browser-auth.config.ts`

- [Line 106](../src/auth/browser-auth.config.ts#L106): `// Same-origin GET fetch may omit Origin. Never grant this exception to writes.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `src/auth/browser-auth.controller.ts`

No remaining comments.

## `src/auth/browser-auth.policy.ts`

No remaining comments.

## `src/auth/browser-cookie.service.ts`

No remaining comments.

## `src/auth/browser-csrf.guard.ts`

No remaining comments.

## `src/auth/browser-security.spec.ts`

No remaining comments.

## `src/auth/csrf.service.ts`

No remaining comments.

## `src/auth/dto/login.dto.ts`

No remaining comments.

## `src/auth/dummy-password-hash.ts`

No remaining comments.

## `src/auth/jwt-temporal.spec.ts`

No remaining comments.

## `src/auth/login-rate-limit.config.ts`

- [Line 36](../src/auth/login-rate-limit.config.ts#L36): `// This verifies an explicit configuration profile, not physical database ownership.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 37](../src/auth/login-rate-limit.config.ts#L37): `// The disposable provisioning harness must independently verify its PostgreSQL cluster.` — Documents isolation, ownership or safe filesystem/environment handling.

## `src/auth/login-rate-limit.guard.ts`

No remaining comments.

## `src/auth/login-rate-limit.spec.ts`

No remaining comments.

## `src/auth/login-response.mapper.spec.ts`

No remaining comments.

## `src/auth/login-response.mapper.ts`

No remaining comments.

## `src/auth/login-timing.spec.ts`

- [Line 129](../src/auth/login-timing.spec.ts#L129): `// Compare booleans so a regression does not print PHC hashes or passwords.` — Prevents credential disclosure in failing test diagnostics.

## `src/auth/sensitive-response-cache.guard.ts`

- [Line 4](../src/auth/sensitive-response-cache.guard.ts#L4): `/** Runs before authentication/rate limiting, so rejected responses are covered. */` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/auth/sessions/access-session.module.ts`

No remaining comments.

## `src/auth/sessions/access-session.service.spec.ts`

No remaining comments.

## `src/auth/sessions/access-session.service.ts`

- [Line 38](../src/auth/sessions/access-session.service.ts#L38): `// Account first, then sessions: shared ordering with logout-all and disable.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 107](../src/auth/sessions/access-session.service.ts#L107): `// Caller already holds account row lock. No additional account/advisory lock here.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.

## `src/auth/sessions/entities/access-session.entity.ts`

No remaining comments.

## `src/users/dto/create-user.dto.spec.ts`

No remaining comments.

## `src/users/dto/create-user.dto.ts`

No remaining comments.

## `src/users/dto/list-users-query.dto.spec.ts`

No remaining comments.

## `src/users/dto/list-users-query.dto.ts`

No remaining comments.

## `src/users/dto/update-user-role.dto.ts`

No remaining comments.

## `src/users/dto/update-user-status.dto.ts`

No remaining comments.

## `src/users/entities/app-user.entity.ts`

No remaining comments.

## `src/users/last-active-admin.spec.ts`

No remaining comments.

## `src/users/users-pagination.spec.ts`

No remaining comments.

## `src/users/users.controller.ts`

- [Line 58](../src/users/users.controller.ts#L58): `// class-transformer discards prototype-related keys before DTO validation.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/users/users.module.ts`

No remaining comments.

## `src/users/users.service.spec.ts`

- [Line 165](../src/users/users.service.spec.ts#L165): `// Compare the dummy to the actual UsersService output, not a duplicated policy.` — Documents logging privacy, request correlation or best-effort failure isolation.

## `src/users/users.service.ts`

- [Line 97](../src/users/users.service.ts#L97): `// Cast in PostgreSQL, before the shared int8 -> Number parser runs.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.
- [Line 98](../src/users/users.service.ts#L98): `// Do not use save(): its generated-ID hydration can already be rounded.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.
- [Line 232](../src/users/users.service.ts#L232): `// Target the exact string ID; save() internally rehydrates identifiers.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.
- [Line 338](../src/users/users.service.ts#L338): `// Match TypeORM's user_id hydration alias. The final projection must be` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.
- [Line 339](../src/users/users.service.ts#L339): `// text, including for locked reads and password-inclusive authentication.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.

## `src/audit/audit-reader.service.spec.ts`

No remaining comments.

## `src/audit/audit-reader.service.ts`

- [Line 88](../src/audit/audit-reader.service.ts#L88): `// Cast before pg's global BIGINT parser runs; never hydrate numeric IDs.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.

## `src/audit/audit.controller.ts`

No remaining comments.

## `src/audit/audit.module.ts`

No remaining comments.

## `src/audit/audit.service.spec.ts`

No remaining comments.

## `src/audit/audit.service.ts`

- [Line 35](../src/audit/audit.service.ts#L35): `// The active HTTP context is authoritative: caller input cannot break correlation.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 36](../src/audit/audit.service.ts#L36): `// Background/service callers may supply an explicit safe ID when no context exists.` — Documents logging privacy, request correlation or best-effort failure isolation.

## `src/audit/dto/audit-query.dto.ts`

No remaining comments.

## `src/audit/dto/audit-timestamp.spec.ts`

No remaining comments.

## `src/audit/dto/audit-timestamp.ts`

- [Line 19](../src/audit/dto/audit-timestamp.ts#L19): `// Preserve basic and reduced-precision ISO times; never accept mixed separators.` — Explains non-obvious calendar/parser compatibility constraints.
- [Line 33](../src/audit/dto/audit-timestamp.ts#L33): `// PostgreSQL's numeric timezone displacement is limited to 15:59.` — Explains non-obvious calendar/parser compatibility constraints.
- [Line 52](../src/audit/dto/audit-timestamp.ts#L52): `// Date.UTC(year, ...) treats 00..99 as 1900..1999; setUTCFullYear does not.` — Explains non-obvious calendar/parser compatibility constraints.

## `src/audit/entities/audit-log.entity.ts`

No remaining comments.

## `src/verification/dto/update-verification-status.dto.ts`

No remaining comments.

## `src/verification/verification.controller.ts`

No remaining comments.

## `src/verification/verification.module.ts`

No remaining comments.

## `src/verification/verification.service.spec.ts`

No remaining comments.

## `src/verification/verification.service.ts`

- [Line 71](../src/verification/verification.service.ts#L71): `// Never use a hydrated/rounded entity identity in a persistence operation.` — Preserves the rationale for exact PostgreSQL BIGINT handling before numeric hydration.

## `src/common/auth/auth.config.ts`

No remaining comments.

## `src/common/auth/jwt-auth.guard.ts`

- [Line 42](../src/common/auth/jwt-auth.guard.ts#L42): `// Preserve the public Bearer login behavior; browser routes have independent policy.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/common/auth/public.decorator.ts`

No remaining comments.

## `src/common/auth/role.enum.ts`

No remaining comments.

## `src/common/auth/roles.decorator.ts`

No remaining comments.

## `src/common/auth/roles.guard.ts`

- [Line 24](../src/common/auth/roles.guard.ts#L24): `// يسمح لها بالمرور بعد فحص JWT بواسطة JwtAuthGuard` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/common/context/request-context.ts`

No remaining comments.

## `src/common/errors/api-error.ts`

No remaining comments.

## `src/common/errors/error-code.ts`

No remaining comments.

## `src/common/errors/exceptions/business-rule-violation.exception.ts`

No remaining comments.

## `src/common/errors/exceptions/conflict.exception.ts`

No remaining comments.

## `src/common/errors/exceptions/external-service.exception.ts`

No remaining comments.

## `src/common/errors/exceptions/resource-not-found.exception.ts`

No remaining comments.

## `src/common/errors/validation-error.spec.ts`

No remaining comments.

## `src/common/filters/http-exception.filter.spec.ts`

No remaining comments.

## `src/common/filters/http-exception.filter.ts`

- [Line 80](../src/common/filters/http-exception.filter.ts#L80): `// Never expose internal exception details to the client.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `src/common/middleware/request-id.middleware.spec.ts`

No remaining comments.

## `src/common/middleware/request-id.middleware.ts`

No remaining comments.

## `src/common/http/sensitive-response-cache.spec.ts`

No remaining comments.

## `src/common/http/sensitive-response-cache.ts`

No remaining comments.

## `src/common/logging/common-logging.module.ts`

No remaining comments.

## `src/common/logging/operational-logger.service.spec.ts`

No remaining comments.

## `src/common/logging/operational-logger.service.ts`

- [Line 6](../src/common/logging/operational-logger.service.ts#L6): `/** Optional output seam for deterministic tests; no external transport or queue. */` — Documents logging privacy, request correlation or best-effort failure isolation.
- [Line 93](../src/common/logging/operational-logger.service.ts#L93): `// Fixed schema/values already bound size. Never truncate JSON or emit raw data.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 100](../src/common/logging/operational-logger.service.ts#L100): `// Operational telemetry is best-effort. Never recurse or affect HTTP/Audit.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `src/common/logging/person2-operation.ts`

- [Line 1](../src/common/logging/person2-operation.ts#L1): `/** Static identifiers only; request paths are inspected, never emitted. */` — Documents logging privacy, request correlation or best-effort failure isolation.

## `src/common/logging/request-completion.spec.ts`

No remaining comments.

## `src/common/logging/request-completion.ts`

- [Line 6](../src/common/logging/request-completion.ts#L6): `// Shared between middleware and early-error filter fallback; weak ownership only.` — Documents logging privacy, request correlation or best-effort failure isolation.

## `src/documentation/swagger-shell.ts`

No remaining comments.

## `src/documentation/swagger-ui.spec.ts`

No remaining comments.

## `src/documentation/swagger-ui.ts`

No remaining comments.

## `test/security/audit-viewer.spec.ts`

No remaining comments.

## `test/security/auth-guards.spec.ts`

No remaining comments.

## `test/security/auth-login-contract.spec.ts`

No remaining comments.

## `test/security/auth-performance.test.cjs`

No remaining comments.

## `test/security/browser-auth.spec.ts`

No remaining comments.

## `test/security/database-profile.test.cjs`

No remaining comments.

## `test/security/docker-isolation.test.cjs`

No remaining comments.

## `test/security/last-active-admin.spec.ts`

- [Line 55](../test/security/last-active-admin.spec.ts#L55): `// Simulates the existing Guard's earlier account read; PostgreSQL tests prove the real race.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `test/security/operational-logging.spec.ts`

No remaining comments.

## `test/security/report-output.test.cjs`

No remaining comments.

## `test/security/sensitive-cache.browser.cjs`

- [Line 23](../test/security/sensitive-cache.browser.cjs#L23): `// Report output helpers: filesystem-only; no infrastructure or credentials.` — Required extraction marker consumed by report-output safety tests.
- [Line 44](../test/security/sensitive-cache.browser.cjs#L44): `// No recursive creation/reuse: even a UUID collision must fail closed.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 61](../test/security/sensitive-cache.browser.cjs#L61): `// Never truncate an existing report, including a symlink or a failed run.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 67](../test/security/sensitive-cache.browser.cjs#L67): `// Only the file exclusively created by this call may be removed.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 73](../test/security/sensitive-cache.browser.cjs#L73): `// End report output helpers.` — Required extraction marker consumed by report-output safety tests.
- [Line 634](../test/security/sensitive-cache.browser.cjs#L634): `// A cacheable public fixture proves that Chrome HTTP caching is really active.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `test/security/sensitive-response-cache.spec.ts`

No remaining comments.

## `test/security/users-pagination.spec.ts`

No remaining comments.

## `test/integration/postgres-rollback.integration-spec.ts`

- [Line 520](../test/integration/postgres-rollback.integration-spec.ts#L520): `// Uses production guards/controllers/services and the independently verified database.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 521](../test/integration/postgres-rollback.integration-spec.ts#L521): `// Tokens are generated in memory, never exported; no login budget is relaxed.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 829](../test/integration/postgres-rollback.integration-spec.ts#L829): `// Either ordering is permitted; each operation is serialized on the account.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 1087](../test/integration/postgres-rollback.integration-spec.ts#L1087): `// Test fixture has signing authority to isolate registry binding from signature rejection.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 1194](../test/integration/postgres-rollback.integration-spec.ts#L1194): `// Both authentication and role guards have completed.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 1746](../test/integration/postgres-rollback.integration-spec.ts#L1746): `// Insert a real row, then a real FK failure: neither may commit.` — Explains real database fault injection, atomicity or fixture restoration.
- [Line 1870](../test/integration/postgres-rollback.integration-spec.ts#L1870): `// Demonstrate the actual driver hazard; all service paths must bypass it.` — Documents logging privacy, request correlation or best-effort failure isolation.
- [Line 1961](../test/integration/postgres-rollback.integration-spec.ts#L1961): `// Explicit loopback HTTP test profile only. This is not a browser/HTTPS certification run.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 2382](../test/integration/postgres-rollback.integration-spec.ts#L2382): `// Finish CSRF bootstrap before creating the next Supertest request.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 2587](../test/integration/postgres-rollback.integration-spec.ts#L2587): `// Simulate only the stale precheck; the transactional INSERT and constraint are real.` — Explains real database fault injection, atomicity or fixture restoration.
- [Line 2718](../test/integration/postgres-rollback.integration-spec.ts#L2718): `// A barrier ensures both requests enter AuditService before either continues.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 2775](../test/integration/postgres-rollback.integration-spec.ts#L2775): `// Fault injection uses the real AuditService and a real FK violation after the domain save.` — Explains real database fault injection, atomicity or fixture restoration.
- [Line 3304](../test/integration/postgres-rollback.integration-spec.ts#L3304): `// Isolated fixture setup, not an application writer. No production DB is used.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 3329](../test/integration/postgres-rollback.integration-spec.ts#L3329): `// Actor represents a request authorized before its own account changed.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 3451](../test/integration/postgres-rollback.integration-spec.ts#L3451): `// Guards already passed.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.
- [Line 3489](../test/integration/postgres-rollback.integration-spec.ts#L3489): `// Subsequent requests still use current DB role/status with the old token.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.

## `test/helpers/access-session.stub.ts`

- [Line 3](../test/helpers/access-session.stub.ts#L3): `/** Explicit storage double for pre-existing HTTP tests of non-storage concerns. * Real registry enforcement is covered by isolated PostgreSQL tests. */` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `postman/collection-quality.spec.ts`

No remaining comments.

## `postman/collection-safety.spec.ts`

- [Line 69](../postman/collection-safety.spec.ts#L69): `// Offline execution of the real exported scripts. No HTTP client or database is used.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `scripts/docker-isolation.cjs`

No remaining comments.

## `scripts/experiment-audit-request-index.cjs`

- [Line 490](../scripts/experiment-audit-request-index.cjs#L490): `// Same maintenance policy in every phase; no cold-cache or WAL-throughput claim.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `scripts/profile-auth-database.cjs`

- [Line 601](../scripts/profile-auth-database.cjs#L601): `// Capture actual mutators, then restore logical fixture state before rollback-only EXPLAIN replay.` — Explains real database fault injection, atomicity or fixture restoration.
- [Line 697](../scripts/profile-auth-database.cjs#L697): `// Observe real advisory-lock serialization across different targets, not simulated sleeps.` — Documents transaction ordering or the precise concurrency boundary; removing it obscures what the test or lock proves.

## `scripts/run-auth-performance.cjs`

- [Line 177](../scripts/run-auth-performance.cjs#L177): `// Private IPC child only, not a configurable public load/DB target.` — Documents a non-obvious security rule, test-fixture limitation or independently verified invariant.
- [Line 234](../scripts/run-auth-performance.cjs#L234): `// Same AppModule, global guards, HTTP exception envelope and validation as main.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 235](../scripts/run-auth-performance.cjs#L235): `// Test wrapper only adds explicit loopback binding; Swagger rendering is not a workload.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `scripts/run-chrome-security.cjs`

- [Line 1025](../scripts/run-chrome-security.cjs#L1025): `// Exercise the actual Swagger interface while the browser still holds HttpOnly cookies.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 1089](../scripts/run-chrome-security.cjs#L1089): `// Same-site but untrusted Origin: automatic cookies still accompany a simple request.` — Clarifies an authentication/browser/cache security boundary or validation limitation.
- [Line 1142](../scripts/run-chrome-security.cjs#L1142): `// Secure cookie must not be sent over ordinary HTTP on a non-localhost test hostname.` — Clarifies an authentication/browser/cache security boundary or validation limitation.

## `scripts/run-docker-isolated.cjs`

- [Line 116](../scripts/run-docker-isolated.cjs#L116): `// Only after local context, engine and pre-existing image checks do we create run files.` — Documents logging privacy, request correlation or best-effort failure isolation.
- [Line 381](../scripts/run-docker-isolated.cjs#L381): `// A separate bounded one-shot verification reuses only the owned database.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 432](../scripts/run-docker-isolated.cjs#L432): `// No rm/down/prune or recursive deletion. Only known credentials created by this run.` — Documents isolation, ownership or safe filesystem/environment handling.

## `scripts/run-postgres-rollback.cjs`

No remaining comments.

## `scripts/run-postman-regression.cjs`

- [Line 22](../scripts/run-postman-regression.cjs#L22): `// Report output helpers: filesystem-only; no infrastructure or credentials.` — Required extraction marker consumed by report-output safety tests.
- [Line 69](../scripts/run-postman-regression.cjs#L69): `// End report output helpers.` — Required extraction marker consumed by report-output safety tests.
- [Line 270](../scripts/run-postman-regression.cjs#L270): `// Explicit allowlist: no inherited DB_*, DATABASE_URL, proxy, rate or .env settings.` — Documents isolation, ownership or safe filesystem/environment handling.
- [Line 296](../scripts/run-postman-regression.cjs#L296): `// Empty disposable working directory prevents ConfigModule from reading project .env.` — Documents isolation, ownership or safe filesystem/environment handling.

## `scripts/seed-isolated-load-data.cjs`

- [Line 69](../scripts/seed-isolated-load-data.cjs#L69): `// Marker is disposable test infrastructure, never an application migration/entity.` — Documents isolation, ownership or safe filesystem/environment handling.

## `scripts/validate-openapi.cjs`

No remaining comments.

## `tests/performance/helpers/isolated-runtime.js`

No remaining comments.

## `tests/performance/users-write.js`

No remaining comments.

## `tests/performance/villages-read.js`

No remaining comments.

## `docker/isolated-entrypoint.cjs`

No remaining comments.

## Validation

- 115 source files reviewed; 5 comment tokens removed; 75 required comment tokens retained. Adjacent line comments are counted separately.
- Comment-stripped emitted JavaScript is byte-identical for all reviewed files before/after cleanup.
- TypeScript no-emit and production build: PASS.
- Report-output safety: 24 passed, zero failures/skips.
- Targeted Jest: 212 tests across 7 suites passed, zero failures/skips. Full Jest was not rerun. An initial command referenced a nonexistent date-test filename; the corrected command passed without test changes.
- PostgreSQL, Newman, Chrome, Docker, k6 and migrations were not executed.
- Local evidence: `.tmp/validation/comment-cleanup-e4a37513-3da0-4ff7-812f-35e76f82411b`. Generated output stays under ignored `.tmp/`; historical evidence was preserved.
