# Authentication Architecture and Security Boundaries

## Integrated browser client boundary

The React session provider restores safe current-user data through the approved cookie-only GET `/api/v1/auth/browser/session`. No JWT is returned or stored in Web Storage. Existing registered-session validation, database-backed role/status checks and mutation CSRF remain unchanged. Local startup safety and bootstrap are separate operational adapters, not replacement authentication logic. See [integration evidence](final-integration-evidence.md) and [team delivery boundaries](final-integration-delivery.md).

Both JWT transports require safe-integer `iat` and `exp` NumericDates, a positive lifetime of at most 900 seconds, and no future issue time or clock tolerance. See [temporal validation policy and evidence](jwt-temporal-validation.md). Normal issued tokens and existing response contracts are unchanged.

The shared credential path now performs one Argon2 verification for missing, disabled and enabled accounts before deciding credential failure. See [login credential-work mitigation](login-timing-mitigation.md) for dummy-hash policy, CPU tradeoffs and separate validation evidence. This reduces an early-exit discrepancy; it does not claim constant HTTP response time.

Scope: implemented Authentication, Authorization, Users, Verification and Audit integration. All changes are local. Browser authentication is **disabled by default**; the repository has no React application. OpenAPI is the API contract; this document explains the implementation rather than defining a second API.

## Technology choices and trade-offs

The official Qaryati requirements (page 3, Application requirements) permit Node.js with NestJS or Express, require a relational database and ORM, and ask for a stack justification covering maintainability, security, testability, scalability and development efficiency. The following explains the suitability of the existing stack for Authentication, Authorization, Users, Verification and Audit. It is an implementation-based rationale, not a claim that the team formally evaluated or rejected every alternative below.

| Technology            | Fit for the implemented backend                                                                                                                                                                                                                                                                                                                                                                                                     | Trade-off and realistic alternative                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **NestJS on Node.js** | Modules, controllers, injectable services and Guards separate HTTP handling, credential verification, token policy and authorization. AuthModule injects collaborators into AuthService and the Guards, making dependencies explicit and allowing focused test doubles. The same credential path serves both login transports. These boundaries support SRP, cohesion and maintainability while reducing duplicated security logic. | NestJS adds framework conventions and decorator/module setup. Express could expose the same APIs with less framework machinery, but dependency wiring, validation and security boundaries would need more explicit project conventions. Neither framework alone guarantees SOLID or secure behavior.                                                                                                                   |
| **TypeScript**        | DTOs, precise string identifier types and public response types document contracts and let compilation catch incompatible changes. For example, UsersService.createUser returns the public user projection instead of claiming to return an entity containing a password hash. Types make refactoring and collaboration easier.                                                                                                     | Types are erased at runtime: DTO validation, database constraints and explicit JWT checks remain necessary. JavaScript would reduce type declarations but lose these compile-time checks; TypeScript does not itself prevent runtime BIGINT rounding.                                                                                                                                                                  |
| **TypeORM**           | Repositories and QueryBuilder keep persistence access inside services. A transaction-scoped EntityManager is shared with AuditService so user mutations or verification decisions and their audit insertions commit or roll back together. Verification also uses a pessimistic row lock. Parameter binding and explicit text projections preserve safe query inputs and exact BIGINT identities.                                   | Services deliberately depend on TypeORM APIs; this is controlled infrastructure coupling, not a fully database-independent domain. Raw node-postgres would provide direct SQL control with more mapping and transaction plumbing; Prisma is another ORM option, but replacing the current ORM would require transaction, query and regression revalidation. ORM use does not remove the need to inspect generated SQL. |
| **PostgreSQL**        | Foreign keys, unique constraints, transactions, row locks, BIGINT identifiers and JSONB audit values fit the existing relational ERD and consistency rules. Database-backed account checks let role/status changes affect subsequent protected requests. Isolated PostgreSQL integration tests exercise real rollback, precision and concurrency behavior beyond mocked repositories.                                               | PostgreSQL requires provisioning, migrations, backups and connection management. MySQL could support a relational design, but PostgreSQL-specific casts, JSONB usage and SQL would need review. SQLite can simplify some local tests but is not a substitute for validating the deployed database's locking and type behavior.                                                                                         |

Security comes from the implemented controls, not the stack names: Argon2id, strict JWT validation, current-account RBAC, CSRF/Origin enforcement, safe response projections and transactionally consistent audit writes remain explicit responsibilities. Nest dependency injection supports dependency inversion and testability; it does not make concrete UsersService or TypeORM dependencies disappear. Additional interfaces or repository layers are not justified solely to claim SOLID compliance.

For development efficiency, one language and existing framework conventions reduce repeated adapter and wiring code within these modules. For scalability, modular boundaries and server-side pagination provide a useful foundation, but no throughput or comparative benchmark is claimed here. Database contention, Argon2 CPU cost, connection limits and the process-local login limiter still need deployment-specific measurement and configuration; multiple instances do not automatically share rate-limit counters.

Implementation references: [AuthModule](../src/auth/auth.module.ts), [AuthService](../src/auth/auth.service.ts), [UsersService](../src/users/users.service.ts), [VerificationService](../src/verification/verification.service.ts) and [AuditService](../src/audit/audit.service.ts). Existing decisions remain in [ADR 001: migrations](adr/001-database-migrations.md), [ADR 002: layered architecture](adr/002-layered-architecture.md) and [ADR 004: authentication transports](adr/004-dual-authentication-transports.md). This rationale does not change those decisions or other team modules.

## Components and dependency direction

| Component                           | Responsibility and actual dependencies                                                                                                                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AuthController                      | Existing Bearer login HTTP adapter; delegates to AuthService.                                                                                                                                                                                                          |
| BrowserAuthController               | CSRF bootstrap, safe browser login response and session-revoking logout; uses AuthService, AccessSessionService, BrowserCookieService and CsrfService.                                                                                                                 |
| AuthService                         | One private verifyCredentials path for normalized email, enabled-account checks and Argon2 verification, reused by both login methods; uses existing UsersService and AccessTokenService.                                                                              |
| AccessTokenService                  | JWT signing and signature/subject checks using JwtService. Bearer has the existing claims; browser JWT adds aud=qaryati-browser and random UUID jti. Cross-transport use is rejected. HS256 and 900 seconds remain configured in AuthModule.                           |
| toLoginResponse / toPublicLoginUser | Pure allowlisted response mapping. Browser login never returns its internal token result directly.                                                                                                                                                                     |
| BrowserAuthConfig                   | Default-off feature gate and startup validation of Origins, CSRF key and proxy configuration; runtime HTTPS/Origin checks.                                                                                                                                             |
| BrowserCookieService                | Strict parsing of owned dotted/base64url cookie values, duplicate/profile rejection and consistent cookie set/clear attributes. Unrelated cookie names are ignored.                                                                                                    |
| CsrfService                         | Random signed double-submit values, constant-time comparison, purpose, expiry and session binding; no database or logging dependency.                                                                                                                                  |
| LoginRateLimitGuard                 | Runs after SensitiveResponseCacheGuard; throttles only LOGIN_ATTEMPT-marked handlers using one process-local per-IP key across both login routes and marks browser error paths. The cache guard, not this rate guard, establishes the sensitive-response cache policy. |
| JwtAuthGuard                        | Selects exactly one credential transport, validates JWT, reloads current user via UsersService and creates request.user/authContext. Public Bearer login retains its previous behavior.                                                                                |
| BrowserCsrfGuard                    | Global browser route availability, Origin, content-type and CSRF enforcement. @Public does not exempt browser login from CSRF.                                                                                                                                         |
| RolesGuard                          | Final global role check against request.user populated from the current database account.                                                                                                                                                                              |
| RequestIdMiddleware / AuditService  | Existing AsyncLocalStorage correlation and transactional audit writes; neither receives cookie/JWT/CSRF material as audit metadata.                                                                                                                                    |

```mermaid
flowchart TD
  Bearer[AuthController] --> Auth[AuthService]
  Browser[BrowserAuthController] --> Auth
  Auth --> Users[Existing UsersService]
  Auth --> Tokens[AccessTokenService]
  Tokens --> JWT[Configured JwtService]
  Browser --> Cookies[BrowserCookieService]
  Browser --> CSRF[CsrfService]
  Request[Incoming request] --> Context[Existing RequestIdMiddleware]
  Context --> Cache[SensitiveResponseCacheGuard]
  Cache --> Rate[LoginRateLimitGuard]
  Rate --> Guard[JwtAuthGuard]
  Guard --> Tokens
  Guard --> Users
  Guard --> CsrfGuard[BrowserCsrfGuard]
  CsrfGuard --> CSRF
  CsrfGuard --> Roles[Existing RolesGuard]
  Roles --> Controllers[Existing protected controllers]
  Controllers --> Transaction[Existing services and transaction manager]
  Transaction --> Audit[Existing AuditService]
```

No business changes were made to teammate modules, database schema/migrations, global BIGINT parser, Users transactions, Verification transactions or Audit writer. Source references: [AuthService](../src/auth/auth.service.ts), [token service](../src/auth/access-token.service.ts), [guard registration](../src/auth/auth.module.ts), [JWT guard](../src/common/auth/jwt-auth.guard.ts), [CSRF guard](../src/auth/browser-csrf.guard.ts), [cookie service](../src/auth/browser-cookie.service.ts).

Global Guard registration order in AuthModule is **SensitiveResponseCacheGuard → LoginRateLimitGuard → JwtAuthGuard → BrowserCsrfGuard → RolesGuard**. RequestIdMiddleware runs before this Guard pipeline where reached; early parser failures can precede it. Guards apply their existing route-specific policies, and failures can stop the pipeline. The exception filter preserves no-store for applicable early errors.

## Bearer and browser request flows

`POST /api/v1/auth/login` still returns access_token, token_type=Bearer, expires_in=900 and safe user. It never sets authentication cookies. One lookup verifies credentials; protected requests separately reload the current account. The role claim is not authoritative. Missing/disabled users are rejected; demotion immediately affects authorization without reissuing JWTs.

```mermaid
sequenceDiagram
    participant Client as Browser client
    participant API as Auth controllers and global guards
    participant DB as Existing UsersService and PostgreSQL

    Client->>API: GET browser/csrf with purpose login
    API-->>Client: HttpOnly CSRF cookie and JSON csrfToken
    Client->>API: POST browser/login with Origin and CSRF
    API->>API: Check rate limit, Origin and login CSRF
    API->>DB: Verify credentials and enabled account
    API-->>Client: HttpOnly JWT and session CSRF cookies
    Client->>API: Protected write with cookies and CSRF
    API->>DB: Reload current account and role
    API->>API: Verify session CSRF and required roles
    API-->>Client: Existing response and X-Request-Id
    Client->>API: POST browser/logout with session CSRF
    API-->>Client: Revoke session and clear cookies
```

`GET /api/v1/auth/browser/csrf` is one HTTP operation with required purpose=login or purpose=session; these are not two paths. Login-purpose bootstrap is pre-authenticated; session-purpose retrieval requires a current active cookie-authenticated account. Unknown bootstrap query fields are rejected. CSRF values are returned in JSON and kept in runtime memory; they are not JWTs. The cookie and header must match, have valid HMAC/purpose/expiry, and session values must validate against the current JWT jti. CSRF is not single-use. Bootstrap/session retrieval rotates the cookie; clients should coordinate concurrent retrievals and use the most recent matching value.

Protected requests with Bearer plus an owned authentication cookie return 401, even for the same user or if one credential is invalid. There is no fallback. Malformed/duplicate owned cookies and the wrong cookie profile are rejected. Browser endpoints reject Authorization headers. Public legacy login still uses its supplied email/password and does not exchange a cookie for a Bearer token.

Cookie-authenticated state-changing requests across existing controllers require Origin and session CSRF. Reads do not require CSRF; a supplied Origin is validated. Browser writes require application/json when Content-Type is supplied; browser login always requires it. Bodyless DELETE/logout remain possible where the actual endpoint allows them. CSRF failures use 403; malformed cookies/JWT/conflicts use 401. The shared error filter maps HTTP 415 to UNSUPPORTED_MEDIA_TYPE while preserving the safe error envelope, Request ID and no-store response policy. Genuine unexpected failures retain HTTP 500 and INTERNAL_SERVER_ERROR. No authentication, Origin or CSRF decision is changed by this classification.

## Configuration and transport boundary

| Setting                                       | Implemented behavior                                                                                                                                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BROWSER_AUTH_ENABLED                          | Unset/false: browser endpoints unavailable (404) and cookie authentication disabled. No default CSRF secret is required while disabled.                                                       |
| BROWSER_AUTH_TRUSTED_ORIGINS                  | Required when enabled; comma-separated exact canonical scheme://host[:port] values. No wildcard, path, user information or prefix matching. Production values require HTTPS.                  |
| BROWSER_AUTH_CSRF_SECRET                      | Required when enabled; at least 32 characters and distinct from JWT_SECRET. Provision privately with strong randomness; never place it in documentation or exports.                           |
| BROWSER_AUTH_TRUSTED_PROXIES | Optional explicit IP/CIDR entries applied to Express globally, including Bearer routes and when Browser Auth is disabled. No blanket true or /0; ingress must prevent untrusted clients impersonating the proxy. |
| BROWSER_AUTH_ALLOW_LOCAL_HTTP                 | Default false. true is allowed only with NODE_ENV=development/test, loopback Origins/hostnames and no trusted proxies. Uses qaryati_dev_access/qaryati_dev_csrf, not production cookie names. |
| LOGIN_RATE_LIMIT / LOGIN_RATE_LIMIT_WINDOW_MS | Existing defaults 5/60000 across both login routes; existing isolated-test-only restrictions on relaxation remain unchanged.                                                                  |

This describes configuration, not permission to enable the feature on the shared database. The optional trusted-proxy setting is documented in .env.example. HTTPS can terminate at an explicitly trusted reverse proxy; an ordinary untrusted X-Forwarded-Proto is not proof of HTTPS. Production cookies are __Host-qaryati_access and __Host-qaryati_csrf with HttpOnly, Secure, SameSite=Lax, Path=/ and no Domain. Cookie expiry is bounded by JWT expiry, and logout clears the same scope. Only bootstrap uses a maximum 300-second pre-auth CSRF lifetime.

Trusted Origin checks require an exact supplied Origin on browser writes; missing/null values fail. Same-origin GET bootstrap may omit Origin only with Sec-Fetch-Site: same-origin and a trusted target Origin. This exception does not apply to writes. Enabled browser mode configures exact-origin credentialed CORS and allows Content-Type, Authorization, X-CSRF-Token and X-Request-Id; it exposes X-Request-Id and Retry-After, never Set-Cookie to JavaScript. SameSite=Lax is not a general cross-site frontend solution; prefer same-origin deployment and separately review any cross-site requirement.

Login attempts, including successful attempts and rejected browser requests, share the process-local budget. The rate guard runs before browser availability/CSRF/account checks; 429 can therefore precede another error, even when browser authentication is disabled. Non-login requests are not put in that budget. Multiple replicas do not share counters.

## Swagger and API clients

The [OpenAPI 3.0.3 file](authentication-users-verification.openapi.json) remains the single source loaded by Swagger at /api/docs/openapi.json. There are 15 operations in this scoped contract. The conditional authentication of purpose=session is explained explicitly: OpenAPI 3.0 cannot encode security conditional on a query value. Security alternatives and x-security-by-purpose describe it; Guards enforce it.

Swagger intentionally uses credentials=omit and persistAuthorization=false. Use its bearerAuth Authorize field for the existing Bearer API. Cookie security definitions describe the protocol; entering their values in Authorize does not set browser HttpOnly cookies. Do not use Swagger Try it out to establish the browser flow. Browser cookies and forbidden headers are managed by the browser, not JavaScript; Origin is automatic on browser writes. Existing Postman regression remains Bearer-based and retains its isolated-write opt-in. It does not by itself prove browser SameSite/CORS behavior.

## Engineering principles applied, with limits

| Principle                           | Actual implementation evidence                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SRP / separation of concerns        | Credential verification in AuthService, JWT policy in AccessTokenService, pure allowlisted mapping, cookie HTTP details in BrowserCookieService, CSRF integrity in CsrfService and enforcement in Guards.           |
| DRY                                 | Both logins reuse verifyCredentials and existing UsersService; token lifetime is one constant; set/clear cookie scope is shared.                                                                                    |
| Cohesion / coupling                 | New browser components live inside AuthModule; Users/Verification/Audit services need no transport-specific changes.                                                                                                |
| OCP                                 | Browser transport extends the authentication boundary while preserving existing controllers and business operations; this is a focused extension, not a claim that no existing class changed.                       |
| DIP / ISP                           | Nest dependency injection and small focused collaborators make testing practical. Auth still uses concrete UsersService; a full ports/adapters rewrite or unused interface was intentionally avoided.               |
| LSP / compatibility                 | LoginRateLimitGuard reuses ThrottlerGuard lifecycle/storage and specializes its key; HTTP regression validates existing Bearer contracts. This is behavioral evidence, not a formal proof for every possible input. |
| KISS / YAGNI                        | One access-session table; no refresh tokens, token-version scheme, framework for pluggable providers or frontend dashboard.                                                                                         |
| Secure by Design / defense in depth | Default-off gating, token audience separation, conflict rejection, exact Origins, HTTPS/host-only cookies, signed session-bound CSRF, current-account RBAC and non-secret correlation.                              |

## Last enabled ADMIN protection: local implementation

**Pending team approval for integration, merge or deployment.** This local User Management policy preserves at least one enabled ADMIN against role/status mutations. It adds no public bootstrap or recovery endpoint and does not claim that an empty installation already has an administrator. First-admin provisioning and recovery remain separately approved operator procedures.

UsersService.updateRole and updateStatus use explicit READ COMMITTED transactions. Both acquire the reserved transaction-scoped advisory key `5855054093545603073` (passed as a decimal string), then the existing target-row lock. Only if the current target is an enabled ADMIN and the proposed state would remove that membership, an EXISTS query checks for another enabled ADMIN with a different exact BIGINT ID. An absent replacement returns HTTP 409 CONFLICT before update/Audit. Existing self-management restrictions retain 403 precedence. All successful updates and Audit writes still share the same EntityManager; errors roll back both and automatically release the advisory lock.

The same advisory key serializes role/status operations across processes connected to the same database. This intentionally trades administrative mutation concurrency for a small, auditable consistency boundary. Ordinary reads and user creation do not take this lock; creation can only add memberships. All future writers that can remove an enabled ADMIN must participate, acquiring the advisory lock before any target-row lock. Direct SQL, external writers and future deletion tools are not protected automatically. This is a cooperative application invariant, not a cross-row database CHECK constraint.

READ COMMITTED ensures that checks after waiting for the lock observe committed predecessor changes. Do not silently change this to REPEATABLE READ. DB-backed Guard checks remain request-time authorization: a request already authorized can later receive 409 after another transaction demotes its actor. No transaction-time actor reauthorization or cancellation policy is introduced. The rule does not repair an already-zero-admin database or relax any authorization rule. F19 and Audit implementations are unchanged.

## Structured operational logging (F19)

The independent CommonLoggingModule supplies allowlisted JSON request-outcome events for this document's API scope, preserving the existing Request ID context and transactional business Audit. It does not log credentials, payloads, URLs, personal addresses or raw exceptions. Logging is best-effort and isolated from HTTP behavior; persistent Audit failures still roll back business mutations. See [operational logging policy, completion guarantees and deployment limits](operational-logging.md). Nest framework startup output remains outside this scoped policy.

## Authentication, User Management, Verification and Audit Integration Boundaries

- **Actor identity:** Controllers take the acting user ID from `request.user.id` populated by JwtAuthGuard, never from a user-supplied body field. RolesGuard enforces the operation's allowed roles. Internal service calls must supply an authenticated/authorized actor through a trusted caller; a service method is not a replacement for HTTP Guards.
- **Current permissions:** JwtAuthGuard reloads the account through UsersService on each protected request. Missing/disabled accounts are rejected; RolesGuard uses the current database role, not a stale JWT role claim. These are request-time checks, not cancellation of an already-running transaction after a later role change.
- **Exact identifiers:** Pass PostgreSQL BIGINT IDs as precise decimal strings. Validate range and canonical form as required by the receiving service. Never use Number/parseInt for lookup or mutation of potentially large IDs, or String() to repair an already-rounded value. Owned read projections cast IDs to text inside PostgreSQL before the unchanged shared parser runs. Verification responses use the string arm of the existing DatabaseId contract; clients must treat IDs as opaque.
- **Atomic Verification and Audit:** VerificationService owns the transaction and pessimistic row lock. It updates only review fields using the exact requested ID and passes that transaction's EntityManager to AuditService.record. Audit insertion must be awaited and errors must propagate so both changes roll back. Do not use an unrelated repository/connection or write Audit after commit. Users creation/role/status operations follow the same shared-manager principle.
- **Correlation and data minimization:** Reuse RequestIdMiddleware and the existing AsyncLocalStorage context. AuditService propagates the request ID. Audit metadata must exclude passwords, hashes, JWTs, cookies and CSRF secrets. New integrations should use safe event fields; the Audit Viewer allowlist does not automatically expose details for new event types.

These are integration contracts for the authentication, user-management, verification and audit modules, not a claim that all teammate workflows are integrated. No teammate module, shared parser, schema or migration is changed by this documentation.

## Limits and related decisions

HttpOnly prevents JavaScript cookie reads; it does not hide JWTs in developer tools or stop same-origin XSS from sending requests. CSRF does not solve XSS. Logout now revokes its registered session before clearing cookies. Account deactivation revokes all sessions atomically; reactivation does not restore them. No React integration, public-certificate/proxy deployment, multi-instance limiter or cross-browser certification is claimed. Bootstrap does not have a separate new rate budget; only the two login attempts share login throttling. Existing global BIGINT precision limitations outside the Audit Viewer remain unchanged.

See [ADR 004](adr/004-dual-authentication-transports.md), [ADR 005](adr/005-browser-cookie-csrf-origin.md), [ADR 006](adr/006-browser-session-lifecycle.md), [Phase D evidence](browser-auth-security-evidence.md), and [HTTP API reference](authentication-users-verification-api.md).

## Access-session registry extension

See [Access Session Management](access-session-management.md) for the current login/Guard transaction boundaries, logout contracts, migration, legacy-token rejection and rollback restrictions. AccessSessionModule is shared by AuthModule and UsersModule without a dependency on UsersService. Existing Guard order and transactional business Audit are preserved.

## Frontend session read integration

The cookie-only `GET /api/v1/auth/browser/session` is a read adapter in `BrowserAuthController`, not a second authentication system. `JwtAuthGuard` reuses AccessTokenService, AccessSessionService and UsersService before the controller maps the safe user and original expiration. Its F19 operation identifier is `auth.browser.session`. There is no token refresh, schema change or bypass of database-backed role/status checks. The frontend keeps only safe session metadata in React memory and restores it from this endpoint on refresh/focus; 401 clears the protected UI. CSRF acquisition is separate and remains mandatory for all cookie-authenticated mutations. See [integration coverage](../frontend/INTEGRATION.md).
