> Current TASK 6 browser transport, shared login budget and 2026-11-20 live results are documented in [architecture](authentication-architecture.md) and [security evidence](browser-auth-security-evidence.md). Earlier phase-specific counts below remain historical snapshots. Browser authentication is disabled by default.

# Qaryati backend security validation

Scope: JWT authentication, role-based access control, audited user/review transactions and login request throttling. The earlier security phases did not add business endpoints or change Postman exports. The later Audit Log Viewer extension adds only GET /api/v1/audit-logs and its tests/documentation; it does not change the shared schema or global BIGINT parser. All work remains local until the owner approves publication.

## JWT and RBAC

`test/security/auth-guards.spec.ts` runs the production AuthModule and its real global JwtAuthGuard/RolesGuard over HTTP. JWT signing and verification use a generated test-only key and the module's actual HS256 configuration. User persistence and domain handlers are mocked, so this suite needs no database and is not a full PostgreSQL end-to-end test.

The 38 cases cover public login; missing/malformed authorization; wrong signatures, expired tokens, future not-before claims and disallowed algorithms; missing/noncanonical/out-of-range JWT subjects; deleted and disabled accounts; current database role overriding stale token claims; all four roles on user-list and both review routes; and rejection before protected handlers execute.

JWT subjects must now be canonical positive decimal PostgreSQL BIGINT values. Invalid signed identities return 401 before user lookup, instead of reaching ID validation or a database query. This does not change URL ID normalization or the shared BIGINT parser.

## Request ID and audit correlation

The existing RequestIdMiddleware and AsyncLocalStorage context remain the only request tracing mechanism. A supplied `X-Request-Id` is accepted only when it is a string of 1-64 ASCII characters, begins with a letter or digit, and contains only letters, digits, underscores or hyphens (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`). Missing, empty, overlong, duplicate/comma-joined, whitespace, control-character, punctuation or non-ASCII values are replaced with a cryptographically generated UUID v4. Values are never trimmed or truncated into acceptance. The 64-character limit matches the existing nullable audit_log.request_id column; no schema or migration changes are needed.

The selected ID is returned in `X-Request-Id`, assigned to the request, and placed in the existing AsyncLocalStorage context. The shared error filter includes that same ID in error JSON. AuditService reads the active context automatically for ADMIN user creation, user role changes, activation/deactivation and VillageName/NameOrigin verification decisions. During an HTTP request, the context ID takes precedence over an explicitly supplied audit ID so an internal caller cannot break response/audit correlation. Outside a request context, an explicit ID is accepted only if it passes the same validation; otherwise the audit field is null. No second request context or new tracing service is introduced.

AuditService still uses the caller's transaction EntityManager and propagates persistence errors. It does not create an independent transaction or save records after commit. An audit failure therefore rolls back the sensitive mutation; the HTTP error retains its request ID, but there is intentionally no committed audit row for that failed transaction. Rejected authentication/authorization requests receive a request ID but do not create a new audit event merely because tracing is enabled.

The existing update/review mutation types continue to store only their explicit state fields: role; enabled; or dataStatus, verifiedBy and verifiedAt. They do not copy request bodies, headers, password hashes, passwords or JWTs into Audit. Unit regressions cover header validation, UUID generation, request-context lifetime, explicit non-HTTP IDs and overlapping asynchronous contexts. Isolated PostgreSQL HTTP tests use the actual controllers, guards, services and transactional AuditService; signed tokens and signing keys exist only in memory. They verify activation and deactivation separately, both verification record types, generated IDs, overlapping requests, error correlation, safe state-field projections and rollback on real audit foreign-key failures. They do not test a real login/password exchange.

Accepted caller IDs are correlation labels, not authentication, proof of identity or globally unique event IDs. Clients can reuse valid IDs; use the audit primary key to identify an individual event. Never place credentials or personal information in request IDs: a syntactically valid caller-supplied value cannot be semantically classified as a secret. Background jobs without a context need an explicit safe correlation ID if tracing is required. AsyncLocalStorage is process-local and does not automatically propagate across queues, worker threads or external services. The Request ID phase did not introduce an access logger or distributed tracing. The later ADMIN-only Audit Log Viewer uses the same existing request IDs; it is not a second tracing system.

## Transactional user creation audit

`POST /api/v1/users` remains ADMIN-only and returns the existing safe User object with HTTP 201. The controller passes `request.user.id` to `UsersService.createUser(dto, adminId)`; no actor field is accepted from the request body. Internal callers must now supply the actor explicitly. Actor IDs use the existing exact BIGINT validation. Username/email normalization, duplicate precheck, unique-constraint conflict handling and Argon2id hashing are preserved. Hashing occurs before the write transaction to avoid holding a database connection during expensive cryptography.

User INSERT and AuditService.record both use the same transaction EntityManager. The CREATE event contains acting ADMIN user_id, new user entity_id, entity_type=AppUser, action=CREATE, the existing database-generated created_at, and the current validated request_id. old_value is null and new_value contains exactly role and enabled. No username, email, password, hash, JWT, request body or authorization header is copied into the audit payload. The HTTP response still excludes passwordHash. A persistence failure is propagated so neither insert commits; unique-constraint races retain their existing 409 behavior.

The dedicated disposable PostgreSQL suite adds eight creation cases: ADMIN and VIEWER success with real Argon2id verification, actor/timestamp/request correlation and safe response/audit fields; a real audit foreign-key failure after observing the inserted user inside the transaction and proving its absence afterward; duplicate username and email rejection; real duplicate INSERT constraint failure with a deliberately stale precheck; and missing/non-ADMIN authorization. The signed JWTs and random passwords are runtime-only. These tests do not access the shared database or weaken rate limiting. A rollback may leave sequence gaps, which are expected PostgreSQL behavior. Direct fixture/bootstrap INSERTs in test provisioning are not application API operations and are not automatically audited.

## Real PostgreSQL transaction atomicity

Run:

```powershell
npm.cmd run test:rollback
```

The dedicated runner requires preinstalled PostgreSQL command-line tools. On this Windows setup the default is `C:/Program Files/PostgreSQL/17/bin`. For another installation set `QARYATI_TEST_PG_BIN` to its bin directory. This command never installs software and never falls back to the shared database.

The runner initializes a new temporary cluster, generates a private random owner password, binds PostgreSQL to loopback on a free port, verifies the server's exact data directory, creates a uniquely named database, and invokes the dedicated Jest configuration. The suite uses only QARYATI_TEST_DB_* variables; application DB_* and DATABASE_URL values are removed from the child environment. Before migrations or fixture writes, the suite independently verifies the database name and exact data-directory identity. synchronize=false and migrationsRun=false prevent writes before that check.

The existing migrations are applied only inside this cluster. No shared schema or migration is changed. Real TypeORM services and AuditService are exercised with real INSERT/UPDATE statements. Fault injection supplies an absent actor only to the audit INSERT, triggering the original PostgreSQL foreign-key constraint after the domain save. It does not change a constraint or mock the transaction.

| Mutation | Failure case | Success case |
| --- | --- | --- |
| User creation | Inserted account disappears after audit FK failure; no audit commits. | Account and safe CREATE audit row commit together. |
| User role | Role and audit count remain unchanged after audit FK failure. | Role and UPDATE audit row commit together. |
| User status | Enabled state and audit count remain unchanged after audit FK failure. | Status and UPDATE audit row commit together. |
| VillageName review | Status, reviewer, verification time, version and update timestamp roll back. | Decision and REJECT audit row commit together. |
| NameOrigin review | Same record and audit rollback checks. | Decision and REJECT audit row commit together. |

The suite also confirms the changed domain state was visible within the transaction before injecting the audit failure. It reads again after rejection to prove rollback from outside the failed transaction. PostgreSQL sequences are not required to roll back, and sequence gaps are not treated as a failure.

The runner stops its own PostgreSQL process, verifies the exact temporary parent/prefix before deletion, removes only that temporary directory, and verifies that .env and the existing untracked docs/Pull Reques file are unchanged. It supports interruption and a suite timeout. An isolation or cleanup failure produces a failing exit code. The dedicated suite is deliberately separate from the default Jest command so a routine test run never opens a database unexpectedly. It now contains the original eight service-level transaction tests plus twelve real HTTP request/audit-correlation cases, plus eight user-creation cases (seven HTTP and one direct-service constraint-race case), for twenty-eight in that historical transaction phase. The later Audit Viewer added twenty-two cases, bringing the actual Phase D suite to fifty; see [current verified evidence](browser-auth-security-evidence.md). The HTTP cases use the same independently verified database and production JWT/RBAC guards without relaxing login limits.

## Login rate limiting

LoginRateLimitGuard now shares one @nestjs/throttler budget across POST /api/v1/auth/login and POST /api/v1/auth/browser/login. It runs globally but increments only LOGIN_ATTEMPT-marked handlers. Public login does not bypass the budget. Browser login additionally requires Origin/CSRF and remains disabled by default. See [current authentication architecture](authentication-architecture.md).

| Setting | Default | Accepted values |
| --- | --- | --- |
| LOGIN_RATE_LIMIT | 5 requests | Positive integer, at most 1000 |
| LOGIN_RATE_LIMIT_WINDOW_MS | 60000 ms | Positive integer, at most 86400000 |

The numeric ranges above are parsing bounds, not permission to weaken protection. Any limit above 5 or window below 60000 ms is rejected at startup unless **all** of these conditions hold:

- `NODE_ENV=test`.
- `QARYATI_ISOLATED_TESTS=true` (the literal string).
- `DB_HOST` is exactly `127.0.0.1`, `localhost`, or `::1`.
- `DB_DATABASE` is `qaryati_person2_isolated` or matches `^qaryati_isolated_[a-f0-9]{8,}$`.

Stricter settings remain allowed without this profile. A test flag alone, a production environment, a remote host, or the shared database name `qaryati` cannot enable relaxed limits. These checks verify configuration only: they do not prove physical database ownership. Before starting a write-enabled backend, the provisioning runner must independently verify its own disposable PostgreSQL process, exact data directory and database identity. Never rename or relabel a shared database to satisfy this check. Do not start the application against a database merely to validate these settings; the configuration tests use an in-memory ConfigService stub.

Missing configuration uses these defaults; blank, zero, negative, fractional, nonnumeric or excessive values fail startup. All login requests count, including successful, failed and malformed requests. Exceeding the budget blocks further login attempts from that address for the configured block/window duration and returns:

```json
{
  "statusCode": 429,
  "code": "TOO_MANY_REQUESTS",
  "message": "Too many login attempts. Please try again later.",
  "requestId": "example-request-id",
  "timestamp": "2026-11-19T12:00:00.000Z",
  "path": "/api/v1/auth/login"
}
```

`Retry-After` reports the remaining block duration in seconds. Admitted requests expose X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Reset. The limiter runs before DTO validation and password verification. JWT-authenticated reads are not blocked when the login quota is exhausted.

The 28 rate-limit/configuration tests use the production AuthModule with mocked login/persistence, the real throttler storage and real HTTP requests. They check exact budgets, success/failure counting, forged forwarding headers, changed emails, expiry using a controlled clock, concurrent attempts, unrelated protected reads and invalid startup settings.

## Postman compatibility and live verification

The exported collection and environment remain unchanged and contain no runtime credentials. The complete collection performs more logins than a default IP budget permits. For a full regression run, explicitly provision and verify a separate disposable backend, configure all four isolated-profile conditions above, and then set `LOGIN_RATE_LIMIT=100` and `LOGIN_RATE_LIMIT_WINDOW_MS=60000`. Do not copy shared database credentials or export runtime credentials/tokens. Never relax a shared/deployed backend to make the collection pass. Test the default five-request policy separately.

See [sanitized security results](backend-security-results.json) for outcomes and execution boundaries. PostgreSQL and Postman records explicitly marked `PREVIOUSLY_VERIFIED_NOT_RERUN` are historical evidence, not verification of the current working tree. Live verification uses a new temporary PostgreSQL cluster and two isolated backend processes: one with the explicit collection-test budget, and another with the five-request policy. It checks actual invalid-password responses, the next 429 and Retry-After, forwarding-header bypass rejection, an authenticated read after login blocking, invalid signed JWT subject rejection, and the exact served OpenAPI document. Request bodies, credentials, tokens and populated environments are not retained.

## Commands and evidence boundaries

```powershell
npm.cmd run build
npm.cmd test -- --runInBand
npm.cmd run test:rollback
```

Use the dated execution results in `backend-security-results.json` for current test totals and verified SHA-256 file hashes. The default Jest suite does not connect to PostgreSQL. The separate rollback suite is run only through its verified disposable-cluster runner. Postman is not automatically rerun; results marked historical must not be combined with current Jest totals. The preceding request-correlation execution passed 253 default Jest cases across 22 suites and 20 separate PostgreSQL integration cases; these are dated previous totals. See the JSON report for the current execution timestamp, commands and file hashes. The earlier 154/160/161/218 counts in dated documentation describe previous snapshots. The new documentation regression checks the 429 example against ApiError properties, required fields and enum, and checks Retry-After units and constraints. The HTTP rate-limit regression compares the actual throttled response and Retry-After with the same OpenAPI contract; login/persistence are mocked, so this does not claim live database authentication.

Swagger UI reads the same OpenAPI JSON and sends actual requests; it does not enforce roles itself. NestJS Guards enforce access. The overview is shortened and the formal specification title remains secondary metadata; implementation limits are documented here and in README rather than repeated in the portal header.

## Remaining deployment limits

- Storage is in memory per application process and resets on restart. Multiple replicas need an agreed shared storage/edge policy; this is not a distributed brute-force defense.
- The application does not enable blanket trust proxy. Arbitrary X-Forwarded-For cannot change the client key unless the request comes through an explicitly configured trusted proxy. BROWSER_AUTH_TRUSTED_PROXIES configures Express trust for both Bearer and Browser routes, even when Browser Auth is disabled. Configure only known proxy IP/CIDR entries with the team; otherwise clients may share the proxy's budget. NAT clients can share a budget. The library also normalizes IPv6 addresses.
- No account lockout, CAPTCHA, multi-factor login, refresh token, CORS policy, load test or general endpoint rate limiting is added here.
- The global PostgreSQL BIGINT-to-Number precision limitation is unchanged.
- A database constraint error during audit persistence is tested. Process crashes, network partitions, concurrent row-lock races and distributed failures are not covered by these rollback cases.
- No result guarantees a security certification or a course grade; full team integration and deployment review remain separate work.

## Read-only ADMIN audit inspection

See [Audit Log Viewer](audit-log-viewer.md) for the current endpoint, exact BIGINT string projection, typed metadata allowlist, validation and operational limits. Current results are in [audit-viewer-validation-results.json](audit-viewer-validation-results.json); earlier backend-security-results.json evidence remains scoped to its original execution. No shared database access or schema migration is required.
