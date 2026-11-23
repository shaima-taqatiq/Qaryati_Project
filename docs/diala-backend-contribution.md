# Qaryati – Backend Development, Authentication & Security

## Integrated full-stack completion — 23 November 2026

The later integrated implementation preserves the submitted backend and adds the approved cookie-only session-restoration endpoint, real role-specific React interfaces and secure isolated local operation. The [current evidence](final-integration-evidence.md) records 1456 Jest tests, 175 PostgreSQL tests, 132 Newman requests / 855 assertions, 117 Audit probes, 68 Chrome HTTPS checks, 41 cache checks, 18 frontend workflows plus one restart test, 45 safety/report checks and eight new tool tests. TypeScript, both builds and OpenAPI passed. These are separate from the dated earlier counts below. The new VERIFIER case proves approve/reject, persisted state and correlated ADMIN Audit using isolated fixtures. See [performance provenance](individual-performance-validation.md), [demonstration](verification-demonstration.md) and [delivery](final-integration-delivery.md). No new measured k6 result, production certification or team merge approval is claimed.

**Developer:** Diala Samer Bakeer  
**Project:** Qaryati – Palestinian Villages Knowledge Platform  
**Course:** Advanced Software Engineering, Fall 2026  
**Documented:** 22 November 2026  
**Status:** Local contribution; integration and deployment require team review.

## 1. Responsibilities and individual scope

Diala Samer Bakeer's contribution covers Authentication, JWT security, User Management, database-backed RBAC, Verification decision integration, transactional Audit Logging, Audit inspection, Access Session Management and related security, testing and documentation. It also includes local authentication/database performance analysis and prepared isolated Docker/k6 tooling.

Village, Governorate, Local Authority, Source and other domain services remain their contributors' work. Their entities/APIs are integration dependencies, not implementation attributed to this developer. Shared architecture, migration and authorship records retain their original ownership. Full-project test counts are not individual authorship counts.

This document separates implementation, historical evidence and unexecuted preparation. The current task ran no database, migrations, Newman, Chrome, Docker or k6 workloads. It does not certify production readiness.

## 2. Technologies, libraries and reasons

Exact versions are recorded in [package.json](../package.json) and [package-lock.json](../package-lock.json). The rationale below explains the existing design, not an invented team benchmark or formal comparison.

| Technology                          | Actual purpose and engineering rationale                                                                                                              | Trade-off                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Node.js/NestJS                      | Modules, controllers, dependency injection, middleware, Guards and filters keep HTTP/security responsibilities explicit and testable.                 | Framework conventions and global wiring still require tests.                         |
| TypeScript                          | DTO/public-response contracts and string IDs make unsafe assumptions visible during compilation.                                                      | Types are erased; runtime validation and DB constraints remain essential.            |
| PostgreSQL                          | Relational integrity, JSONB, row/advisory locks and transactions fit provenance, accounts and Audit.                                                  | Provisioning, availability, privileges and backups need operational decisions.       |
| TypeORM/pg                          | Repositories and QueryBuilder provide parameterized access; EntityManager coordinates atomic changes; raw SQL handles precise IDs/session operations. | Deliberate PostgreSQL/ORM coupling is not a database-independent domain.             |
| argon2                              | Argon2id password creation and real/dummy verification preserve costly password work without request-time dummy hashing.                              | CPU/memory cost needs throttling and bounded loads.                                  |
| @nestjs/jwt / Node crypto           | HS256 tokens, secure session UUIDs/random secrets and signed CSRF with timing-safe comparison.                                                        | Key entropy, rotation and clock synchronization remain operational concerns.         |
| @nestjs/throttler                   | Shared Bearer/Browser login-attempt budget within one process.                                                                                        | No persistent/distributed counter is claimed.                                        |
| class-validator/class-transformer   | DTO checks, normalization and strict query handling reject unsafe input before SQL.                                                                   | Transformation does not replace authorization or DB integrity.                       |
| AsyncLocalStorage                   | Propagates the existing validated Request ID to Audit/logging without another tracing framework.                                                      | Process-local correlation is not identity or distributed tracing.                    |
| swagger-ui-express/OpenAPI          | Local interactive documentation renders one existing 3.0.3 specification and Bearer Authorize.                                                        | Schemas must match actual HTTP behavior, not just DTO names.                         |
| Ajv/ajv-formats                     | Existing schema/example validator uses the local OpenAPI meta-schema.                                                                                 | Its dialect adaptation and executed scope remain documented.                         |
| Jest/ts-jest/Nest testing/Supertest | Unit and real local HTTP tests isolate rules and verify Guard/controller/error contracts.                                                             | Mocked persistence does not prove DB locking or rollback.                            |
| Newman/Postman                      | Automated regression reuses runtime tokens/IDs and checks positive/negative API workflows.                                                            | Write execution needs verified disposable data; exports must remain credential-free. |
| Chrome CDP/local HTTPS tools        | Earlier browser runs tested Cookies, CSRF, Origins and caching.                                                                                       | One browser/local pinned TLS does not certify public PKI/proxies.                    |
| Docker/k6                           | Prepared isolated packaging and bounded authenticated read/write workloads.                                                                           | Actual execution is unverified; tools are absent from the current PATH.              |

NestJS was retained instead of bare Express to preserve consistent DI/security boundaries; TypeScript instead of plain JavaScript improves compile-time feedback. Replacing TypeORM or PostgreSQL would require revalidating transactions, SQL, locks and precision. BCrypt is an alternative, not a second algorithm to add: the implementation uses Argon2id despite older internal planning wording. See [technology trade-offs](authentication-architecture.md#technology-choices-and-trade-offs).

## 3. Architecture and design principles

[AuthModule](../src/auth/auth.module.ts) wires credential, token, session and Guard collaborators. [UsersModule](../src/users/users.module.ts) owns account APIs. The independent [AccessSessionModule](../src/auth/sessions/access-session.module.ts) avoids a circular dependency on UsersService. [AuditModule](../src/audit/audit.module.ts) separates writes from read-only inspection.

```mermaid
flowchart LR
    Controllers --> AuthService
    AuthService --> UsersService
    AuthService --> AccessTokenService
    AuthService --> AccessSessionService
    Guards --> AccessTokenService
    Guards --> AccessSessionService
    Guards --> UsersService
    UsersService --> AuditService
    UsersService --> AccessSessionService
    VerificationService --> AuditService
    UsersService --> DB[(PostgreSQL)]
    AccessSessionService --> DB
    VerificationService --> DB
    AuditService --> DB
    AuditReaderService --> DB
```

Controllers adapt HTTP, services own rules, DTOs validate input, and the login mapper owns output formatting. AccessTokenService handles claims/cryptography; current session/account eligibility is checked separately. AuditService uses its caller's EntityManager rather than committing independently.

This supports SRP, separation of concerns, DRY, DI, high cohesion and controlled coupling. It is pragmatic layered architecture, not a pure infrastructure-independent Clean Architecture implementation. No artificial inheritance/interfaces were added merely to claim LSP/ISP. Explicit policy allowlists are intentional. Small duplication between two Verification projections is preferable to an unproven generic abstraction. See [architecture](authentication-architecture.md) and the existing shared [ADR 002](adr/002-layered-architecture.md).

## 4. Authentication, hashing and login

[AuthService](../src/auth/auth.service.ts) shares verifyCredentials between Bearer and Browser login:

1. Trim/lowercase email and perform the password-inclusive account lookup.
2. Perform exactly one argon2.verify: stored hash for existing accounts, precomputed dummy Argon2id hash for missing accounts. Disabled accounts still perform real verification.
3. Reject missing/disabled users or wrong passwords with generic 401 Invalid credentials. A dummy match never authenticates a nonexistent account. Unexpected lookup/verifier errors remain sanitized operational failures.
4. Lock/reread the current account in session creation, check enabled status, issue/register the token and commit before returning success.

The dummy is neither a DB account nor request-time hashing. Tests compare its parameters with actual creation policy without exposing hashes. This reduces an expensive-work timing difference; lookup/network/scheduling differences mean it is not a perfect constant-time guarantee. See [timing mitigation](login-timing-mitigation.md).

[AccessTokenService](../src/auth/access-token.service.ts) preserves HS256 and a 900-second policy. Both transports require safe-integer nonnegative iat/exp, exp > iat, lifetime <=900, no future iat and no expired exp, using zero tolerance. sub is a precise positive decimal string within PostgreSQL BIGINT. Signed jti must be UUID v4 and match a registered session. Browser aud is exactly qaryati-browser; Bearer rejects aud. Current permissions come from DB, not role claims. Issuer/new Bearer audience are not enforced. Valid shorter lifetimes remain acceptable; server clocks must be synchronized.

Bearer output remains access_token/token_type/expires_in plus safe user fields. Browser JSON contains user/expiry/CSRF but never its JWT. [The mapper](../src/auth/login-response.mapper.ts) formats responses. JWT_SECRET must be configured with at least 32 characters; length does not prove entropy. No Refresh Token exists. See [temporal validation](jwt-temporal-validation.md).

## 5. User Management and account lifecycle

[UsersController](../src/users/users.controller.ts) is ADMIN-only. [UsersService](../src/users/users.service.ts) trims usernames, normalizes emails, hashes passwords, handles duplicate username/email races and returns safe user data. Password hashes use select:false and are explicitly selected only for credential checks.

Creation and CREATE Audit share one transaction. Role/status changes preserve self-modification restrictions, lock their target, update intended fields and record safe before/after data. Disabling revokes sessions inside the same transaction. There is no public registration, user deletion, password reset/update or normal first-admin bootstrap endpoint.

GET /users preserves its legacy Array. GET /users/paginated defaults to page=1/size=20, size <=100, role, strict enabled=true/false, trimmed username/email search q and allowlisted sort. Unknown/duplicate/array values, unsafe integers and offsets above 1,000,000 are rejected. Bound parameters and escapeLike preserve literal wildcard search. Numeric ID tie-breakers make ordering deterministic. Offset pagination may shift under concurrent writes; exact counts have a cost. See [pagination](users-pagination.md).

The last-enabled-ADMIN rule uses one transaction advisory lock before the target row lock and current-state check. Removing the last enabled ADMIN returns 409 without Audit; promotions/reactivations/unrelated changes remain allowed. READ COMMITTED and cooperating lock order are deliberate. This is a local business policy pending team approval, not bootstrap, a database CHECK constraint or protection from privileged direct SQL.

## 6. RBAC and Guards

AuthModule orders sensitive-response policy, login throttling, JwtAuthGuard, BrowserCsrfGuard and RolesGuard. Credential verification occurs later, so early rate/Origin/CSRF/media rejection need not run Argon2.

[JwtAuthGuard](../src/common/auth/jwt-auth.guard.ts) checks transport/claims/session, then reloads current enabled account. [RolesGuard](../src/common/auth/roles.guard.ts) uses that DB role: stale ADMIN claims cannot retain access after demotion. Users/Audit inspection require ADMIN; Verification permits ADMIN or VERIFIER. Logout APIs require eligible authentication, not necessarily ADMIN.

Protected/Browser flows reject conflicting Cookie/Bearer credentials instead of falling back. Public Bearer login intentionally retains its previous public behavior. A request authorized before a concurrent change may finish; no mid-transaction actor reauthorization or cancellation guarantee is claimed.

## 7. Verification workflow and access-control integration

[VerificationService](../src/verification/verification.service.ts) operates on the team's VillageName/NameOrigin entities; their ordinary CRUD is not attributed to this contribution. It validates exact IDs/statuses, opens a transaction, locks the row and requires PENDING. Decisions are VERIFIED, DISPUTED or REJECTED.

Updates target the exact requested ID and change status/reviewer/time, updated timestamp and version. Text projections prevent BIGINT rounding before hydration. Audit uses the same EntityManager. Invalid IDs return 400, valid missing IDs 404, and repeated/non-PENDING decisions 409. Competing decisions serialize so only one wins; Audit failure rolls the decision back. No expectedVersion API was added to these decision endpoints. Ordinary Village-edit version checks remain a separate team contract. See [integrity evidence](verification-data-integrity.md).

## 8. Audit Logging and traceability

[AuditService](../src/audit/audit.service.ts) records actor, entity/type ID, action, timestamp, selected safe old/new fields and Request ID. HTTP AsyncLocalStorage is authoritative; background callers may supply an explicit safe ID. Account creation, role/status changes and the two Verification decisions use transactional Audit. Failure must not leave a successful unaudited mutation.

[AuditReaderService](../src/audit/audit-reader.service.ts) serves ADMIN-only GET /audit-logs. Filters cover actor/entity/action/request/date range. Pagination defaults to 1/20, size <=100; sorting is createdAt DESC then numeric id DESC. Missing matches return 200/empty content. IDs are strings; safeAuditDetails allowlists known metadata instead of returning raw JSON. Strict timestamp parsing rejects invalid dates/offsets/reversed ranges while preserving supported ISO forms and microsecond comparisons.

Request IDs are 1–64 safe characters, beginning alphanumeric and otherwise alphanumeric/underscore/hyphen. Invalid/missing values become secure generated IDs. Correlation is not authentication or uniqueness. No public Audit mutation API exists, but storage is not WORM/cryptographically tamper-evident; DB administrators remain trusted. LOGIN_FAILED in an enum does not mean every rejected login is persisted. See [Audit contract](audit-log-viewer.md).

## 9. Access Sessions, logout and revocation

[AccessSessionService](../src/auth/sessions/access-session.service.ts) owns registry SQL. auth_session stores UUID, BIGINT user reference, transport and creation/expiry/revocation timestamps, not JWTs. Guard validation matches signed jti/sub/transport/exp, requires unrevoked/unexpired state and reloads the current account. Invalid sessions return generic 401; store errors fail closed through sanitized 500 rather than fallback or false logout success.

Bearer logout revokes its presented session. Browser logout revokes before clearing Cookies. Logout-all revokes the current account's sessions across transports. Disable atomically combines status, revocation and Audit; reactivation never resurrects revoked tokens.

Login/logout-all lock account before sessions. Disable keeps advisory -> account -> session revocation -> Audit order. Single-session revocation does not acquire an account lock afterwards. Already-authorized requests can finish; fresh post-confirmation requests must fail with revoked tokens. Legacy signed tokens without registered sessions are rejected, never auto-registered. All instances need coordinated cutover/re-login; older binaries may reaccept revoked JWTs, so a live registry table drop is unsafe rollback. No refresh, retention job or session UI exists. See [session design](access-session-management.md).

## 10. Browser and operational security

[BrowserAuthConfig](../src/auth/browser-auth.config.ts), [Cookie service](../src/auth/browser-cookie.service.ts), [CSRF service](../src/auth/csrf.service.ts) and [CSRF Guard](../src/auth/browser-csrf.guard.ts) implement the optional Browser flow, disabled by default. Production-profile Cookies are HttpOnly/Secure/SameSite=Lax/Path=/, no Domain, with __Host- names. Local HTTP is restricted to explicit development/test loopback profiles. Exact Origins and explicit trusted proxies are required; arbitrary forwarded headers are not trusted.

Login bootstrap returns signed pre-auth CSRF; Browser login requires Origin and matching purpose-bound Cookie/header. Session CSRF binds to jti and expiry and protects Cookie-authenticated writes/logout. JSON supplies the CSRF value; the authentication JWT is Cookie-only. Both owned Cookies are HttpOnly. HttpOnly does not hide tokens in developer tools or cure XSS, and SameSite does not replace CSRF/Origin checks.

Login defaults to five attempts/60 seconds/IP shared across both transports. Relaxation requires NODE_ENV=test, an explicit flag and constrained disposable DB configuration; that configuration is not proof of actual ownership. Counters remain process-local.

Sensitive responses use Cache-Control:no-store and Pragma:no-cache, including relevant failures. This does not erase old caches, JS objects or BFCache. [HttpExceptionFilter](../src/common/filters/http-exception.filter.ts) preserves structured status/code/message/requestId/timestamp/path and optional fieldErrors, maps 415 correctly and hides internal SQL/stacks. The limiter supplies 429/Retry-After.

[OperationalLoggerService](../src/common/logging/operational-logger.service.ts) emits bounded timestamp/level/event/requestId/operation/statusCode/durationMs JSON, never raw bodies, exceptions, query strings, credentials, emails or IPs. Fixed values/validated IDs resist injection. Completion attempts are once per observed request; output failure/backpressure may lose events without breaking HTTP/Audit. Framework logs and production retention remain separate responsibilities.

## 11. PostgreSQL, TypeORM and consistency

[AppUser](../src/users/entities/app-user.entity.ts), [AuditLog](../src/audit/entities/audit-log.entity.ts) and [AccessSession](../src/auth/sessions/entities/access-session.entity.ts) map the relevant tables. SQL migrations enforce foreign keys, username/email uniqueness and role/status/time constraints. The [ERD](erd.md) preserves the original team model; the session extension is documented separately.

The shared int8-to-Number parser is unchanged. Owned user/verification/Audit paths cast IDs to text before hydration, use exact-string parameters and reject invalid subjects. Converting an already-rounded Number to String cannot repair precision. Future integration must preserve that boundary.

| Migration                                                                           | Responsibility                                        |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------- |
| [1700000000000](../src/database/migrations/1700000000000-CreateTables.ts)           | Existing team schema/constraints                      |
| [1700000000001](../src/database/migrations/1700000000001-SeedGovernorates.ts)       | Existing governorate seed, not ADMIN provisioning     |
| [1700000000002](../src/database/migrations/1700000000002-CreateAccessSessions.ts)   | Session table, FK/time checks and user/expiry indexes |
| [1700000000003](../src/database/migrations/1700000000003-AddAuditRequestIdIndex.ts) | Reversible non-unique Audit request_id index          |

AppModule registers the order, keeps synchronize=false and currently enables migrationsRun. **Do not start this build against an existing database before approval.** The current task changes no migration/entity and runs no database operation.

Request IDs are correlation, not uniqueness keys. Index UP creates the non-unique B-tree; DOWN drops only that index. Ordinary CREATE INDEX can block Audit writes and associated transactions. CONCURRENTLY needs a separately reviewed transaction policy. Session-table rollback and old binaries need a coordinated security procedure; local migration tests are not deployment approval.

## 12. Actual REST APIs

The following **15 operations** come from the existing [OpenAPI contract](authentication-users-verification.openapi.json). Lists describe documented outcomes, not a claim every response was exercised today. Browser endpoints additionally require enabled mode; disabled mode returns 404. The CSRF GET has two purposes, not two endpoints.

| Method | Endpoint                                         | Authorization/protection                                                   | Documented statuses                    |
| ------ | ------------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------- |
| POST   | `/api/v1/auth/login`                             | Public credentials; shared throttle                                        | 200, 400, 401, 429, 500                |
| POST   | `/api/v1/users`                                  | ADMIN; current enabled account/session                                     | 201, 400, 401, 403, 409, 415, 500      |
| GET    | `/api/v1/users`                                  | ADMIN; current enabled account/session                                     | 200, 401, 403, 500                     |
| GET    | `/api/v1/users/{id}`                             | ADMIN; current enabled account/session                                     | 200, 400, 401, 403, 404, 500           |
| PATCH  | `/api/v1/users/{id}/role`                        | ADMIN; current enabled account/session                                     | 200, 400, 401, 403, 404, 409, 415, 500 |
| PATCH  | `/api/v1/users/{id}/status`                      | ADMIN; current enabled account/session                                     | 200, 400, 401, 403, 404, 409, 415, 500 |
| PATCH  | `/api/v1/verification/village-names/{id}/status` | ADMIN, VERIFIER; current enabled account/session                           | 200, 400, 401, 403, 404, 409, 415, 500 |
| PATCH  | `/api/v1/verification/name-origins/{id}/status`  | ADMIN, VERIFIER; current enabled account/session                           | 200, 400, 401, 403, 404, 409, 415, 500 |
| GET    | `/api/v1/audit-logs`                             | ADMIN; current enabled account/session                                     | 200, 400, 401, 403, 500                |
| GET    | `/api/v1/auth/browser/csrf`                      | Purpose-dependent login bootstrap/current Cookie session and Origin policy | 200, 400, 401, 403, 404, 500           |
| POST   | `/api/v1/auth/browser/login`                     | Enabled Browser mode, Origin and login CSRF                                | 200, 400, 401, 403, 404, 415, 429, 500 |
| POST   | `/api/v1/auth/browser/logout`                    | Browser session, Origin and session CSRF                                   | 204, 401, 403, 404, 500                |
| GET    | `/api/v1/users/paginated`                        | ADMIN; current enabled account/session                                     | 200, 400, 401, 403, 500                |
| POST   | `/api/v1/auth/logout`                            | Bearer session only; Cookie rejected                                       | 204, 401, 500                          |
| POST   | `/api/v1/auth/logout-all`                        | Bearer OR Cookie; Cookie requires Origin/CSRF                              | 204, 401, 403, 415, 500                |

Legacy Users returns Array; paginated Users/Audit use content/page/size/totalElements/totalPages. Bearer login retains access_token/token_type/expires_in/user. Browser login returns user/expires_in/csrfToken without JWT. Logout/logout-all success has no body (204). Detailed request/response/error schemas remain in one contract rather than a second definition.

Implementation: [AuthController](../src/auth/auth.controller.ts), [BrowserAuthController](../src/auth/browser-auth.controller.ts), [UsersController](../src/users/users.controller.ts), [VerificationController](../src/verification/verification.controller.ts) and [AuditController](../src/audit/audit.controller.ts).

## 13. Swagger/OpenAPI

[setupSwaggerUi](../src/documentation/swagger-ui.ts) exposes /api/docs and /api/docs/openapi.json using local assets and the single OpenAPI 3.0.3 JSON. Styling/navigation change presentation, not protection. Bearer Authorize has persistAuthorization=false and credentials omitted to avoid automatic Cookie conflicts; no JWT is preconfigured or committed.

Runtime packaging needs the JSON, built CSS and SQL assets. Tests compare controller method/path/role/status and examples/error schemas. Schema validity alone is not live-response proof; HTTP/storage/browser evidence is separate. Swagger writes lack Postman isolation guards and must target disposable approved data only.

## 14. Test strategy and meaningful cases

| Layer                    | Evidence scope                                                                                        | Sources                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Unit/Jest                | Claims, credential work, DTOs, mapping, error handling, context and logging failures                  | src/auth, src/users, src/audit, src/verification and src/common tests                                               |
| HTTP with doubles        | Production Guards/controllers, authorization, Cookie/CSRF/Origin, statuses and headers                | [Guard tests](../test/security/auth-guards.spec.ts), [Browser tests](../test/security/browser-auth.spec.ts)         |
| Real isolated PostgreSQL | Constraints, precision, rollback, current sessions, migration reversibility and controlled lock waits | [Integration suite](../test/integration/postgres-rollback.integration-spec.ts)                                      |
| Newman/API harness       | Automated login/roles/users/verification/Audit and negative cases with runtime variables              | [Collection](../postman/Qaryati_API_Tests.postman_collection.json), [runner](../scripts/run-postman-regression.cjs) |
| Chrome/local HTTPS       | Actual Cookies, CSRF/Origin/logout/token exposure and HTTP caching                                    | [Security runner](../scripts/run-chrome-security.cjs), [cache probe](../test/security/sensitive-cache.browser.cjs)  |
| Filesystem-only          | Unique outputs, collisions, safety refusals and mocked failure cleanup                                | [Report-output tests](../test/security/report-output.test.cjs)                                                      |
| Prepared Docker/k6       | Offline/mocked safety and workload checks; not container/load proof                                   | `docker-isolated-validation.md` (historical/deferred artifact, not included in this worktree)                       |

Cases include stale-role JWTs, disabled accounts, temporal/session mismatch, signature/algorithm tampering, cross-user revocation, post-acknowledgement denial, Audit rollback, adjacent BIGINTs and conflicting decisions. PostgreSQL tests use independent connections and controlled gates instead of arbitrary sleeps. A negative HTTP status can be an expected passing security assertion. Mocked repositories do not prove real locking.

## 15. Verified results and exact commands

### Latest targeted marker-fix validation: 22 November 2026

The approved fix restored only two report-helper boundary comments in the Postman runner. Emitted executable JavaScript was unchanged. The passing fix summary (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/validation-summary.json`; not included in a fresh clone), recorded at **2026-11-22T14:40:12.154Z**, supersedes the earlier report-safety failure below; the historical run is retained rather than rewritten.

| Check                    | Latest recorded result                     | Command/evidence                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Report-safety            | **24/24 PASS, 0 failed/skipped**           | `node --test test/security/report-output.test.cjs`; output (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/report-output.tap`; not included in a fresh clone)                                                                                                                          |
| TypeScript               | **PASS**, exit 0                           | `node node_modules/typescript/bin/tsc --noEmit --incremental false --project tsconfig.json`; log (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/typescript.log`; not included in a fresh clone)                                                                                       |
| Production compilation   | **PASS**, exit 0; app not started          | `npm.cmd run build`; log (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/build.log`; not included in a fresh clone)                                                                                                                                                                    |
| Relevant Jest regression | **90/90 PASS, 3 suites, 0 failed/skipped** | Postman safety/quality and Swagger tests; JSON (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/jest.json`; not included in a fresh clone), log (local-only evidence: `.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/jest.log`; not included in a fresh clone) |

The exact targeted Jest command was `npm.cmd test -- --runInBand --runTestsByPath postman/collection-safety.spec.ts postman/collection-quality.spec.ts src/documentation/swagger-ui.spec.ts --json --outputFile=.tmp/validation/report-marker-fix-bea2ebe3-923f-4a39-b93f-1319ffc4f24e/jest.json`.

**The full 836-test/44-suite Jest run below preceded this marker fix and was not rerun afterwards.** The 90 targeted tests are not an additional 90 unique tests to add to 836. The 24 filesystem tests are a separate layer. No DB/Newman/Chrome/Docker/k6 execution is implied. This documentation update itself reads saved evidence and performs Markdown checks only.

### Earlier cleanup snapshot: 22 November 2026, before the marker fix

| Validation                     | Actual result                                                                  | Executed command/evidence                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full configured TypeScript     | PASS, exit 0                                                                   | `node node_modules/typescript/bin/tsc --noEmit --incremental false --project tsconfig.json`; log (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/typescript.log`; not included in a fresh clone)                                                                                                                                                                                   |
| Production compilation         | PASS, exit 0; no server start                                                  | `npm.cmd run build`; log (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/build.log`; not included in a fresh clone)                                                                                                                                                                                                                                                                |
| Standard Jest                  | **836 passed, 44 suites, 0 failed/skipped**                                    | `npm.cmd test -- --runInBand --json --outputFile=.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/jest.json`; JSON (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/jest.json`; not included in a fresh clone), log (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/jest.log`; not included in a fresh clone) |
| Additional report-safety tests | **13 passed, 11 failed, 0 skipped; 24 total**                                  | `node --test test/security/report-output.test.cjs`; output (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/report-output.tap`; not included in a fresh clone)                                                                                                                                                                                                                      |
| Comment cleanup                | Identical emitted JavaScript, removeComments=true, for both cleaned test files | Equivalence record (local-only evidence: `.tmp/validation/diala-contribution-ee26199b-9426-45b3-8fc8-70b33dcb0677/baseline-and-cleanup.json`; not included in a fresh clone)                                                                                                                                                                                                                                                      |

The additional failures were the earlier snapshot's delivery blocker, not an application vulnerability or DB result. Missing Postman report-helper extraction comments prevented eleven cases from reaching their behavioral assertions. The later approved two-comment fix restored extraction and all 24 tests passed, as recorded above. The older output remains historical evidence.

The full Jest total includes other project modules. Real PostgreSQL integration has a separate filename/configuration and is not silently counted in standard Jest. Do not reuse this fixed evidence directory for reruns; allocate a new directory or use console output.

### Earlier executions: not rerun in this task

| Date/stage                            | Recorded results                                                             | Evidence                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-11-21 Audit index implementation | 175 isolated PostgreSQL tests passed, including UP/DOWN and persistence      | Summary (local-only evidence: `.tmp/validation/audit-request-index-implementation-40d13031-6ec3-48af-9d93-41b87a8c53a5/validation-summary.json`; not included in a fresh clone)                  |
| 2026-11-21 Access Sessions            | 132 Newman requests/855 passed assertions; 117 separate Audit harness checks | Stage summary (local-only evidence: `.tmp/validation/access-sessions-23592a1e-3ed8-4678-8028-fe70072ef521/validation-summary.json`; not included in a fresh clone)                               |
| Same session stage                    | 68 Chrome/HTTPS and 41 HTTP-cache checks passed                              | Same dated summary; no new browser run                                                                                                                                                           |
| Same session stage                    | OpenAPI: 15 operations, 154 examples, 302 references, 91 cache policies      | Same summary; no validator rerun today                                                                                                                                                           |
| 2026-11-22 Docker/k6 preparation      | 23 offline safety/mocked tests passed; runtime BLOCKED                       | Preparation summary (local-only evidence: `.tmp/validation/isolated-infrastructure-preparation-919b4400-c02f-4d5b-a7d4-1aa52f12a069/preparation-validation.json`; not included in a fresh clone) |

Older report-safety runs remain historical. The latest approved fix has its own 24/24 passing record above; it does not erase or relabel the earlier 13/24 run. Newman/Chrome were not rerun after the latest migration or cleanup. Reading saved results checks their scope/consistency, not independent reproduction or deployed behavior. .tmp links are ignored local evidence, absent from a fresh clone unless sanitized delivery is approved. See [evidence index](backend-validation-index.md).

## 16. Performance and measured optimization

The [authentication benchmark](authentication-performance.md) used bounded actual local HTTP and SQL without weakening login throttling. Final Run B recorded:

| Workload            | Concurrency | HTTP 2xx p50/p95/p99 ms | Phase requests/s |
| ------------------- | ----------- | ----------------------- | ---------------- |
| Protected user read | 1           | 1.232 / 1.747 / 2.140   | 759.255          |
| Protected user read | 4           | 2.507 / 3.257 / 5.515   | 1513.782         |
| Protected user read | 8           | 4.652 / 5.586 / 7.331   | 1668.675         |
| Paginated Users     | 4           | 3.970 / 5.936 / 6.769   | 944.584          |

Latency increased while throughput gains diminished. This does not establish PostgreSQL as the cause. Tests were short, warm, hot-key and same-host closed-loop measurements, not production capacity. Four serial login successes had p95 58.645 ms; concurrent login included five successes and three genuine 429s. Burst RPS is not sustained allowed login throughput or reliable login p99.

[Database profiling](auth-database-profiling.md) captured actual service SQL with 820 measured EXPLAINs. Indexed email/account/session paths were small, so no speculative optimization was applied to them. Exact totals/search and advisory serialization have known costs and remain explicit consistency/API decisions.

The [temporary Audit index experiment](audit-request-id-index-experiment.md) repeated baseline/index/drop/reindex on 100,000 Audit records. Unique Request ID COUNT p50/p95 changed 8.602/9.295 to 0.014/0.017 ms; SELECT changed 8.683/9.268 to 0.020/0.026 ms. Shared hits fell 1,539 to 4. Index storage was 4,087,808 bytes (3.898 MiB). A shared-ID newest-page SELECT became slightly slower; rolled-back INSERT probes did not prove a stable write penalty or committed throughput.

This justified one non-unique reversible index, not a claim all APIs became faster. No measurements were rerun today. New authenticated village-read and Users create/update k6 scripts are prepared only: no actual avg/p95/RPS/error results exist for them yet. Existing authentication/SQL evidence does not automatically satisfy the complete project-wide read/write load requirement.

## 17. ADRs and alternatives

| Record                                                   | Relevance/status                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [ADR 001](adr/001-database-migrations.md)                | Existing shared explicit migrations instead of synchronize=true; no new authorship claimed |
| [ADR 002](adr/002-layered-architecture.md)               | Existing shared layered-module architecture                                                |
| [ADR 003](adr/003-optimistic-concurrency.md)             | Team Village-edit optimistic version context; Verification uses its documented row locks   |
| [ADR 004](adr/004-dual-authentication-transports.md)     | Bearer compatibility plus separate Browser transport                                       |
| [ADR 005](adr/005-browser-cookie-csrf-origin.md)         | Cookie, exact Origin and signed session-CSRF strategy                                      |
| [ADR 006](adr/006-browser-session-lifecycle.md)          | Historical deferred-revocation decision, superseded locally without deleting reasoning     |
| [Current session decision](access-session-management.md) | PostgreSQL registry without Refresh Tokens, with explicit availability/rollout trade-offs  |

Other choices are allowlisted Audit projection, fail-closed session lookup, no positive authorization cache, scoped text-ID fixes instead of a global parser change, and measured indexing. The [STRIDE threat model](security-threat-model.md) documents boundaries/residual risks, not production certification.

## 18. Team integration boundaries

Actor identity must come from the authenticated Guard, not body fields. Collaborators must preserve exact IDs and share the mutation EntityManager with Audit. Role/status writers must honor advisory/account lock ordering; disable must revoke sessions transactionally. Different managers/direct SQL can bypass these guarantees.

Verification consumes existing VillageName/NameOrigin entities and FKs. Normal team CRUD and resetting review metadata remain its domain contract. Global Guards/filter/middleware, AppModule migration registration, CORS, package/build changes and deployment are shared review surfaces.

Docker fixtures target only independently verified disposable DBs. Prepared village workloads follow existing APIs and do not alter or claim ownership of VillageService. External provider integration and remaining domain modules remain separate team work.

## 19. Limitations and pending work

- The earlier report-safety blocker is resolved by the approved two-comment fix: 24/24 passed. This does not remove the separate integration, evidence-delivery and unexecuted infrastructure limits below.
- No existing DB schema/ledger, ADMIN access, production secrets or backup/recovery was inspected. First ADMIN provisioning and password recovery require separate operator approval.
- Browser auth is off by default; React/public TLS/proxy/cross-browser integration is not certified. Throttling is process-local, telemetry best-effort.
- Active tokens are reusable; already-authorized requests can finish. No Refresh Tokens, retention job or session UI is claimed.
- Last-admin/session/index integration needs team acceptance; old binaries/migration rollback require coordinated security planning.
- Docker/k6 are absent from PATH. Images, actual container startup, PG16 migration compatibility, resource limits and real load results remain unverified. Stop-only cleanup retains containers/network; removal needs approval.
- Team-wide Docker deployment, mandatory complete performance evidence, external integration and remaining domain coverage are not attributed here or marked complete.
- Ignored evidence is not a GitHub deliverable automatically. The new document/comment changes need a fresh delivery review before staging; no Git operation is authorized by this document.

## 20. Safe running and verification

From the repository root with existing reviewed dependencies:

```powershell
node node_modules/typescript/bin/tsc --noEmit --incremental false --project tsconfig.json
npm.cmd run build
npm.cmd test -- --runInBand
node --test test/security/report-output.test.cjs
```

The last command passed 24/24 in the latest marker-fix validation. It uses owned temporary filesystem fixtures and mocked infrastructure, not PostgreSQL/Chrome. Build emits ignored artifacts without starting the app. Use a new unique directory for any new report; never overwrite the evidence path in Section 15.

**Do not run npm start/start:dev/start:prod or legacy test:e2e against the existing private configuration.** Automatic migrations can modify a real database; a setup flag is not isolation proof. Read [reproducibility](testing-reproducibility.md), [Postman safety](postman-test-safety.md) and `docker-isolated-validation.md` (historical/deferred artifact, not included in this worktree) before separately approved DB/Newman/Chrome/container/load execution. A different port/name alone is insufficient. Opening this document executes none of those tools.

Fresh-clone delivery must include approved new modules, SQL/CSS/OpenAPI assets and locked dependencies, not just tracked files. Keep private .env, credentials/tokens, DB files, private keys, browser profiles and generated output out of submission. docs/Pull Reques remains excluded. Preserve historical contributor records; prepare focused commits/PRs only after explicit approval.

## 21. Conclusion and engineering value

Diala Samer Bakeer's work establishes a cohesive security/administration boundary: current-account authorization, exact identities, registered token revocation, controlled Verification transitions and atomic Audit. Value comes from defined failure semantics, maintainability and evidence, not endpoint/assertion counts.

Real DB concurrency/rollback evidence complements unit/HTTP tests; measured SQL justified a narrow reversible index. Stable login/list contracts and preserved decisions support team review. At the earlier backend-only snapshot, the assessment remained qualified: the marker-fix validation passed TypeScript, build, 24 report-safety tests and 90 targeted Jest tests; the earlier full Jest suite passed 836 tests across 44 suites. The report-safety blocker is resolved. Unexecuted Docker/k6 and production/team integration remain outside the validated claims.

## Final comment-only verification (2026-11-22)

The [complete source comment inventory](diala-source-comment-inventory.md) records 115 reviewed source files, five redundant comment tokens removed, and the reasons for retaining security, transaction and tooling comments. Emitted JavaScript remained identical. The latest checks passed: TypeScript, production build, 24/24 report-output tests and 212/212 targeted Jest tests across seven suites. These targeted results are separate from the earlier 836/836 full-suite result and earlier 90/90 targeted run. No database or browser/infrastructure validation was rerun.
