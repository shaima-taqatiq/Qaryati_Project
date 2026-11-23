# Access Session Management

## Scope and compatibility

Qaryati now uses a PostgreSQL-backed registry for 900-second HS256 access tokens. There are no refresh tokens. Bearer login retains its JSON fields; Browser login retains HttpOnly cookies and never returns JWT in JSON. Both transports require a signed UUID `jti` and an active matching registry row. JWT signature, temporal claims, exact BIGINT subject, transport separation and current database role/enabled checks remain mandatory.

Legacy JWTs are deliberately rejected: a valid signature without a registered session is insufficient. The server never auto-registers a supplied token. Browser authentication remains disabled by default. Swagger continues using Bearer with cookies omitted.

## API behavior

| Endpoint                         | Credentials and protection                                                    | Success                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| POST /api/v1/auth/logout         | Bearer only; Cookie credentials rejected                                      | 204; revoke only the presented session; no body or cookies                                                |
| POST /api/v1/auth/logout-all     | Bearer OR Cookie, never both; Cookie requires trusted Origin and session CSRF | 204; revoke all current user's sessions, including this session; clear owned cookies for Cookie transport |
| POST /api/v1/auth/browser/logout | Browser Cookie, trusted Origin and session CSRF                               | 204; revoke current Browser session before clearing authentication/CSRF cookies                           |
| PATCH /api/v1/users/{id}/status  | Existing ADMIN authorization, self/last-admin restrictions                    | Existing response; disabling atomically revokes all sessions                                              |

Revoked, expired, missing or mismatched sessions receive the existing generic 401 envelope. An already authenticated concurrent logout can also return 204; replay after revocation receives 401. Store failures propagate to the sanitized operational 500 path, never an authentication fallback or false logout success. Responses remain no-store and correlated. No new persistent business Audit event is added for login/logout.

## Data model and ownership

The new migration [CreateAccessSessions](../src/database/migrations/1700000000002-CreateAccessSessions.ts) creates auth_session: UUID primary key, BIGINT user foreign key, allowlisted transport, creation/expiry/revocation timestamps, time constraints and user/expiry indexes. It stores no JWT, password, cookie, CSRF token, email or IP. Historical migrations are unchanged. Users are not deleted by this feature; the foreign key prevents an orphaned session.

[AccessSessionService](../src/auth/sessions/access-session.service.ts) owns registry SQL. Its independent Nest module depends on DataSource, not UsersService; AuthModule and UsersModule reuse it without a circular import. [AccessTokenService](../src/auth/access-token.service.ts) remains responsible for JWT cryptography/claims. [JwtAuthGuard](../src/common/auth/jwt-auth.guard.ts) checks the registry and reloads current account permissions. IDs remain precise decimal strings and SQL parameters; the shared BIGINT parser is unchanged.

## Transactions and concurrency

- Login verifies credentials with the existing one-Argon2-operation path before opening a short READ COMMITTED transaction. It then locks the account, rechecks enabled/current role, signs and inserts the matching session. No successful login response or cookie is sent before commit.
- Logout-all locks the account before updating sessions. Disable retains advisory lock → account row lock → current-state checks → status/session update → existing Audit → commit. The registry helper uses the caller's EntityManager and never starts a nested transaction there.
- Single-session logout is an atomic conditional update, without acquiring an account lock afterwards. Repeated revocation cannot restore a session.
- Login before logout-all is revoked; login after logout-all commits may succeed. Account disable blocks a subsequent login. A login issued immediately before disable is revoked in the disable transaction.
- Audit failure rolls back status, revocations and inserted Audit together. Re-enabling an account never restores revoked sessions.

The guarantee applies to requests checking state after the revocation commits. Requests already authorized can finish. All instances must use the registry and the same authoritative PostgreSQL database; no positive in-memory authentication cache is introduced. Direct SQL account-status writers bypass the service's permanent-revocation step and must be reviewed before integration.

## Deployment, retention and rollback

**Local implementation only; team review and schema/deployment approval remain required.** AppModule already runs registered migrations during startup. Do not start this build against the existing local qaryati or a team database before approval: that would apply the new migration automatically. Validation runners must provision and verify their own disposable cluster/database first.

Deployment requires a coordinated cutover of all backend instances. Existing unregistered tokens require re-login; do not leave old instances serving authentication or silently accept legacy tokens. The new token claims do not change login response fields, but invalidate historical signed fixtures and sessions. No public session-administration UI or password recovery is added.

Removing the registry check or rolling back to an older binary can make copied revoked JWTs acceptable again until their signed expiry. A rollback therefore requires coordinated shutdown/draining, a reviewed token-invalidating strategy or waiting beyond the maximum old-token lifetime, and client re-login. Dropping the table while new instances run fails authentication; do not treat the down migration as a safe live rollback. Key rotation affects other instances and must be explicitly planned.

Expired rows are rejected independently of cleanup. There is no automatic retention job in this scope. An operator can later approve bounded deletion of rows whose expires_at has passed, with controlled batches and retention policy; do not delete active or unexpired revoked records. One insert per successful login and a registry read per protected request add database load. Later [isolated authentication benchmarks](authentication-performance.md) and [database profiling](auth-database-profiling.md) measure bounded local workloads; they do not establish production capacity.

HttpOnly does not eliminate XSS; revocation does not prevent use of a stolen still-active token before detection. Existing process-local login counters are unchanged. No production proxy, cross-browser or frontend integration certification is implied.

## Validation and evidence

The new run is recorded separately under `.tmp/validation/access-sessions-23592a1e-3ed8-4678-8028-fe70072ef521/`. Reports are ignored local artifacts, not available in a fresh clone. See its final summary for actual execution counts, retries and report locations. Historical reports describe earlier snapshots and remain unchanged.

Coverage includes explicit storage doubles for existing database-independent HTTP tests; those doubles are not proof of database enforcement. Real PostgreSQL tests exercise registered/unregistered tokens, per-session/all-session revocation, disable/reactivate, rollback after actual Audit insertion, precision, and independently observed row-lock waiters. Chrome validation uses actual local HTTPS and a disposable browser/database; no production secrets or populated client exports are retained. See [testing prerequisites](testing-reproducibility.md).

## Access-session implementation-stage validation (historical snapshot)

The final runs of that implementation stage passed with zero failures/skips: 836 Jest tests (44 suites), 157 isolated PostgreSQL tests, 132 Newman requests / 855 assertions, 117 additional Audit harness checks, 68 real Chrome/HTTPS checks, 41 Chrome HTTP-cache checks, 24 report-output safety tests and the production build. OpenAPI matched 15 operations, 154 examples, 302 references and 91 response cache policies. Counts are separate units, not additive coverage. Earlier failed attempts are retained and explained in the new summary. These are local results, not production or team-integration approval.

Later test-only security additions and the Audit Request ID index migration have separately dated validation in the [current evidence index](backend-validation-index.md). The earlier Newman/Chrome results below are not claimed as reruns after that migration.

Final implementation-stage evidence summary (local-only evidence: `.tmp/validation/access-sessions-23592a1e-3ed8-4678-8028-fe70072ef521/validation-summary.json`; not included in a fresh clone) and exact changed-file manifest (local-only evidence: `.tmp/validation/access-sessions-23592a1e-3ed8-4678-8028-fe70072ef521/changed-files.json`; not included in a fresh clone). These non-clickable references identify ignored local reports; the documented results remain readable without them.

### Exact files changed in this implementation

**Modified**

- [src/app.module.ts](../src/app.module.ts)
- [src/auth/access-token.service.spec.ts](../src/auth/access-token.service.spec.ts)
- [src/auth/access-token.service.ts](../src/auth/access-token.service.ts)
- [src/auth/auth.controller.ts](../src/auth/auth.controller.ts)
- [src/auth/auth.module.ts](../src/auth/auth.module.ts)
- [src/auth/auth.service.spec.ts](../src/auth/auth.service.spec.ts)
- [src/auth/auth.service.ts](../src/auth/auth.service.ts)
- [src/auth/browser-auth.controller.ts](../src/auth/browser-auth.controller.ts)
- [src/auth/browser-auth.policy.ts](../src/auth/browser-auth.policy.ts)
- [src/auth/jwt-temporal.spec.ts](../src/auth/jwt-temporal.spec.ts)
- [src/auth/login-rate-limit.spec.ts](../src/auth/login-rate-limit.spec.ts)
- [src/auth/login-timing.spec.ts](../src/auth/login-timing.spec.ts)
- [src/common/auth/jwt-auth.guard.ts](../src/common/auth/jwt-auth.guard.ts)
- [src/common/logging/person2-operation.ts](../src/common/logging/person2-operation.ts)
- [src/documentation/swagger-ui.spec.ts](../src/documentation/swagger-ui.spec.ts)
- [src/users/last-active-admin.spec.ts](../src/users/last-active-admin.spec.ts)
- [src/users/users-pagination.spec.ts](../src/users/users-pagination.spec.ts)
- [src/users/users.module.ts](../src/users/users.module.ts)
- [src/users/users.service.spec.ts](../src/users/users.service.spec.ts)
- [src/users/users.service.ts](../src/users/users.service.ts)
- [test/integration/postgres-rollback.integration-spec.ts](../test/integration/postgres-rollback.integration-spec.ts)
- [test/security/audit-viewer.spec.ts](../test/security/audit-viewer.spec.ts)
- [test/security/auth-guards.spec.ts](../test/security/auth-guards.spec.ts)
- [test/security/auth-login-contract.spec.ts](../test/security/auth-login-contract.spec.ts)
- [test/security/browser-auth.spec.ts](../test/security/browser-auth.spec.ts)
- [test/security/last-active-admin.spec.ts](../test/security/last-active-admin.spec.ts)
- [test/security/operational-logging.spec.ts](../test/security/operational-logging.spec.ts)
- [test/security/sensitive-response-cache.spec.ts](../test/security/sensitive-response-cache.spec.ts)
- [test/security/users-pagination.spec.ts](../test/security/users-pagination.spec.ts)
- [scripts/run-chrome-security.cjs](../scripts/run-chrome-security.cjs)
- [docs/authentication-architecture.md](authentication-architecture.md)
- [docs/authentication-users-verification-api.md](authentication-users-verification-api.md)
- [docs/authentication-users-verification.openapi.json](authentication-users-verification.openapi.json)
- [docs/security-threat-model.md](security-threat-model.md)
- [postman/Qaryati_API_Tests.postman_collection.json](../postman/Qaryati_API_Tests.postman_collection.json)
- [README.md](../README.md)

**Added**

- [src/auth/sessions/access-session.module.ts](../src/auth/sessions/access-session.module.ts)
- [src/auth/sessions/access-session.service.spec.ts](../src/auth/sessions/access-session.service.spec.ts)
- [src/auth/sessions/access-session.service.ts](../src/auth/sessions/access-session.service.ts)
- [src/auth/sessions/entities/access-session.entity.ts](../src/auth/sessions/entities/access-session.entity.ts)
- [src/database/migrations/1700000000002-CreateAccessSessions.ts](../src/database/migrations/1700000000002-CreateAccessSessions.ts)
- [test/helpers/access-session.stub.ts](../test/helpers/access-session.stub.ts)
- [docs/access-session-management.md](access-session-management.md)
