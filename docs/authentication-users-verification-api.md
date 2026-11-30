# Qaryati Authentication, Users, Verification and Audit API reference

The backward-compatible [paginated user-list extension](users-pagination.md) adds `GET /api/v1/users/paginated`. The legacy list below remains a plain Array. Current pagination execution evidence is stored separately from the historical security-validation results.

**Owner:** Diala Samer Mohammad Bakeer. **Scope:** implemented authentication, user management, verification and their audit effects. This reference describes the current local remediation working tree; it is not a claim that the new changes have been merged or deployed.

## Sensitive response caching

Responses under `/api/v1/auth`, `/api/v1/users`, `/api/v1/verification` and `/api/v1/audit-logs` use `Cache-Control: no-store` and legacy-compatibility `Pragma: no-cache`, independently of Bearer/Cookie transport. The early scoped cache-policy guard covers successful responses and authentication/authorization/rate-limit/validation rejections. The existing exception filter reapplies the same policy for errors before controller guards, including malformed JSON. Status codes, JSON, `Set-Cookie`, CSRF, Request ID and rate-limit headers remain unchanged. Swagger/static assets and other team API families are outside this policy. No extra `Expires` response header or ETag removal is required; cookie expiry remains in `Set-Cookie`.

`no-store` controls compliant HTTP caches; it does not erase responses previously cached under an older policy, application-managed caches, existing JavaScript objects or browser back-forward cache (a page/DOM snapshot). A future frontend must clear its own sensitive state on logout and revalidate authentication when a page is restored. Reverse proxies/CDNs must preserve the origin's headers rather than override them. This change does not claim production proxy or cross-browser certification.

Focused HTTP tests: `npm.cmd test -- --runInBand test/security/sensitive-response-cache.spec.ts src/common/http/sensitive-response-cache.spec.ts`. Existing isolated PostgreSQL regressions also assert these headers. After building, run the separate opt-in Chrome/HTTPS cache probe with `node test/security/sensitive-cache.browser.cjs`. It uses installed Chrome, PostgreSQL and OpenSSL, verifies its disposable database before startup, and cleans up its temporary profile/certificate/database. Its sanitized report is written outside the repository to the OS temporary directory, or to `QARYATI_CACHE_REPORT` when explicitly configured. Existing tool locations can be supplied through `QARYATI_TEST_CHROME`, `QARYATI_TEST_PG_BIN` and `QARYATI_TEST_OPENSSL`. The probe keeps HTTP cache enabled and uses a cacheable positive control; it distinguishes actual HTTP cache results from untested back-forward cache behavior. No packages or certificates are installed.

- [OpenAPI 3.0.3 specification](authentication-users-verification.openapi.json): import into Swagger UI or a compatible OpenAPI documentation tool, including API-Dog where supported. Team agreement on the submission documentation tool remains a team decision.
- [Implementation and security overview](authentication-authorization-verification.md).
- [Postman isolation, fixture lifecycle and cleanup](postman-test-safety.md).
- [Sanitized isolated API execution evidence](postman-isolated-remediation-results.json).

## Connection, authentication and roles

The default origin is `http://localhost:3000`; `PORT` can override it. All paths below already contain `/api/v1`. In the Postman environment, `base_url` includes that prefix, for example `http://localhost:3000/api/v1`. Do not append it twice. There is no additional global prefix in main.ts.

Send JSON bodies with `Content-Type: application/json`. Bearer clients continue to send:

`Authorization: Bearer <access-token>`

Protected operations also accept the optional browser Cookie flow when enabled, with CSRF/Origin enforcement on writes. Sending both authentication credentials is rejected; see [browser architecture and exact boundaries](authentication-architecture.md). Browser authentication is disabled by default.

Login issues an HS256 token with `sub`, `role`, `jti`, `iat` and `exp`, valid for 900 seconds. The server verifies signature/temporal claims and the active PostgreSQL session, then reloads the user and checks current enabled status and database role. JWT claims do not keep an old role authoritative after a role change. Missing, invalid or expired tokens, and disabled accounts, are rejected. `JWT_SECRET` must be privately configured and at least 32 characters; `JWT_EXPIRES_IN` is not read by the current fixed-lifetime configuration.

| Operation                             | ADMIN | EDITOR | VERIFIER | VIEWER |
| ------------------------------------- | ----- | ------ | -------- | ------ |
| Manage users                          | Yes   | No     | No       | No     |
| View/filter audit logs                | Yes   | No     | No       | No     |
| Review VillageName/NameOrigin         | Yes   | No     | Yes      | No     |
| Read villages and their names/origins | Yes   | Yes    | Yes      | Yes    |
| Create/edit village information       | Yes   | Yes    | No       | No     |

Village CRUD belongs to the other module and is documented in [the P1 reference](api-reference.md). The sixteen documented operations cover Authentication (Bearer, Browser and session revocation), Users, Verification and Audit inspection. The browser CSRF GET has two purpose values, not two paths. There is no registration, password-reset, refresh-token or user-deletion endpoint. Bearer logout and cross-transport logout-all are implemented; see [Access Session Management](access-session-management.md).

## Conventions and response schemas

All examples are illustrative, not existing records, test accounts or live responses. Replace credential placeholders privately. They must never be used as deployment defaults.

Request bodies reject unknown properties. DTO errors return 400 with fieldErrors. Valid-but-absent user/review IDs return 404. User IDs normalize leading zeros; review IDs reject leading zeros. Both are positive PostgreSQL BIGINT values at most `9223372036854775807`.

The shared global PostgreSQL BIGINT parser is unchanged. Authentication, Users, Verification decision and Audit Viewer paths preserve exact identifiers by projecting database IDs as text before hydration and using precise decimal-string parameters; converting an already-rounded Number to String cannot restore precision. Clients should treat IDs as opaque. The existing DatabaseId response contract is preserved; these guarantees do not imply that unrelated team modules have changed their shared-parser behavior. See [Verification integrity](verification-data-integrity.md) and [the implementation and precision boundary](diala-backend-contribution.md#11-postgresql-typeorm-and-consistency).

| Schema        | Required fields                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| LoginResponse | access_token:string; token_type:Bearer; expires_in:900; user:{id:string, username:string, email:string, role:Role}                                    |
| User          | id:DatabaseId; username:string; email:string; role:Role; enabled:boolean; createdAt:date-time                                                         |
| VillageName   | id, villageId, sourceId, name, language, nameType, periodFrom, periodTo, dataStatus, createdBy, createdAt, updatedAt, verifiedBy, verifiedAt, version |
| NameOrigin    | id, villageId, sourceId, meaning, explanation, dataStatus, createdBy, createdAt, updatedAt, verifiedBy, verifiedAt, version                           |

DatabaseId is an integer or decimal string. createdBy/verifiedBy can be null; periodFrom/periodTo are nullable integers; explanation is nullable text; verifiedAt is nullable date-time. Responses from successful reviews have non-null verifiedBy/verifiedAt. Password/passwordHash/password_hash are never part of these response schemas. Full field types, enums and request constraints are defined in the OpenAPI components.

## Implemented endpoints

### POST /api/v1/auth/login

Log in with email and password. **Access:** Public; no token required.

Public endpoint. Wrong password, unknown user and disabled account all return 401 with Invalid credentials. Login does not create an audit record.

**Request body:** `LoginRequest`.

```json
{
  "email": "admin@example.test",
  "password": "<set-local-test-password>"
}
```

Email must be valid; password must be a non-empty string. Login does not impose the create-user password-length rule. Password spaces are preserved. Outer whitespace in an email can fail DTO validation before service normalization.

**Success:** `200`, schema `LoginResponse`.

```json
{
  "access_token": "<access-token>",
  "token_type": "Bearer",
  "expires_in": 900,
  "user": {
    "id": "2",
    "username": "sample_admin",
    "email": "admin@example.test",
    "role": "ADMIN"
  }
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### POST /api/v1/users

Create a user. **Access:** ADMIN with Bearer JWT.

Username and email must be unique. The new account is enabled. No password hash is returned. User creation and a CREATE audit entry share one PostgreSQL transaction. The audit records the acting ADMIN ID, new user ID, database timestamp and current Request ID; new_value contains only role and enabled, with old_value null. If either insert fails, neither account nor audit is committed.

**Request body:** `CreateUserRequest`.

```json
{
  "username": "sample_viewer",
  "email": "viewer@example.test",
  "password": "<set-local-test-password>",
  "role": "VIEWER"
}
```

Username: 3–50 characters after trimming. Email: valid and at most 150 characters. Password: 12–128 characters, with spaces preserved. Role: ADMIN, EDITOR, VERIFIER or VIEWER. Unknown fields are rejected. Uniqueness uses trimmed username and normalized lowercase email.

**Success:** `201`, schema `User`.

```json
{
  "id": 42,
  "username": "sample_viewer",
  "email": "viewer@example.test",
  "role": "VIEWER",
  "enabled": true,
  "createdAt": "2026-11-12T12:00:00.000Z"
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `409 CONFLICT`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### GET /api/v1/users

List users. **Access:** ADMIN with Bearer JWT.

Returns a plain array ordered by createdAt descending. This endpoint currently has no pagination/filter/sort query contract.

**Request body:** none.

**Success:** `200`, schema `User[]`.

```json
[
  {
    "id": 42,
    "username": "sample_viewer",
    "email": "viewer@example.test",
    "role": "VIEWER",
    "enabled": true,
    "createdAt": "2026-11-12T12:00:00.000Z"
  }
]
```

**Expected error statuses:** `401 UNAUTHORIZED`, `403 FORBIDDEN`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### GET /api/v1/users/{id}

Get a user by ID. **Access:** ADMIN with Bearer JWT.

A syntactically valid absent ID returns 404. Invalid IDs such as abc or zero return 400.

**Path parameter:** Positive PostgreSQL BIGINT up to 9223372036854775807. Leading zeros are normalized, so 02 and 2 identify the same user. Invalid syntax/range returns 400.

**Request body:** none.

**Success:** `200`, schema `User`.

```json
{
  "id": 42,
  "username": "sample_viewer",
  "email": "viewer@example.test",
  "role": "VIEWER",
  "enabled": true,
  "createdAt": "2026-11-12T12:00:00.000Z"
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/users/{id}/role

Change another user role. **Access:** ADMIN with Bearer JWT.

Self-role changes return 403 with You cannot change your own role, including equivalent leading-zero IDs. The role update and UPDATE audit entry share one transaction. Subsequent protected requests use the current database role.

**Local policy, pending team integration approval:** A change that removes an enabled ADMIN requires another enabled ADMIN. Otherwise HTTP 409 CONFLICT is returned with `At least one enabled ADMIN account must remain`; no mutation or Audit row is committed. Existing self-modification still returns 403. Non-reducing changes, promotions and reactivations retain their behavior.

**Path parameter:** Positive PostgreSQL BIGINT up to 9223372036854775807. Leading zeros are normalized, so 02 and 2 identify the same user. Invalid syntax/range returns 400.

**Request body:** `UpdateRoleRequest`.

```json
{
  "role": "EDITOR"
}
```

**Success:** `200`, schema `User`.

```json
{
  "id": 42,
  "username": "sample_viewer",
  "email": "viewer@example.test",
  "role": "EDITOR",
  "enabled": true,
  "createdAt": "2026-11-12T12:00:00.000Z"
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 CONFLICT`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/users/{id}/status

Activate or deactivate another account. **Access:** ADMIN with Bearer JWT.

Use enabled=true to reactivate. Every self-status change is prohibited, including self-activation, and returns 403 with You cannot change your own account status. The update and UPDATE audit entry share one transaction. Disabled users cannot log in or use an existing JWT. Disabling also revokes all sessions inside this transaction; reactivation does not restore them.

**Local policy, pending team integration approval:** A change that removes an enabled ADMIN requires another enabled ADMIN. Otherwise HTTP 409 CONFLICT is returned with `At least one enabled ADMIN account must remain`; no mutation or Audit row is committed. Existing self-modification still returns 403. Non-reducing changes, promotions and reactivations retain their behavior.

**Path parameter:** Positive PostgreSQL BIGINT up to 9223372036854775807. Leading zeros are normalized, so 02 and 2 identify the same user. Invalid syntax/range returns 400.

**Request body:** `UpdateStatusRequest`.

```json
{
  "enabled": false
}
```

**Success:** `200`, schema `User`.

```json
{
  "id": 42,
  "username": "sample_viewer",
  "email": "viewer@example.test",
  "role": "VIEWER",
  "enabled": false,
  "createdAt": "2026-11-12T12:00:00.000Z"
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 CONFLICT`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/verification/village-names/{id}/status

Review a pending village name. **Access:** ADMIN or VERIFIER with Bearer JWT.

Only PENDING records may transition to VERIFIED, DISPUTED or REJECTED. The response preserves the entity fields and projects BIGINT identifiers as exact decimal strings under the existing DatabaseId contract, not the nested village-name mapper DTO. verifiedBy and verifiedAt are assigned by the server. DISPUTED uses audit action VERIFY; REJECTED uses REJECT. Repeat review returns 409.

**Path parameter:** Canonical positive decimal PostgreSQL BIGINT from 1 to 9223372036854775807. Leading zeros are rejected. Values are validated without Number conversion.

**Request body:** `ReviewRequest`.

```json
{
  "status": "VERIFIED"
}
```

**Success:** `200`, schema `VillageName`.

```json
{
  "id": "101",
  "villageId": "10",
  "sourceId": "20",
  "name": "Sample village",
  "language": "en",
  "nameType": "SPELLING",
  "periodFrom": null,
  "periodTo": null,
  "dataStatus": "VERIFIED",
  "createdBy": null,
  "createdAt": "2026-11-12T12:00:00.000Z",
  "updatedAt": "2026-11-12T12:00:00.000Z",
  "verifiedBy": "3",
  "verifiedAt": "2026-11-12T12:00:00.000Z",
  "version": 1
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 CONFLICT`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/verification/name-origins/{id}/status

Review a pending name origin. **Access:** ADMIN or VERIFIER with Bearer JWT.

Only PENDING records may transition to VERIFIED, DISPUTED or REJECTED. The response preserves the entity fields and projects BIGINT identifiers as exact decimal strings under the existing DatabaseId contract. Review metadata and the audit entry are saved in the same transaction. A previously reviewed record returns 409.

**Path parameter:** Canonical positive decimal PostgreSQL BIGINT from 1 to 9223372036854775807. Leading zeros are rejected. Values are validated without Number conversion.

**Request body:** `ReviewRequest`.

```json
{
  "status": "VERIFIED"
}
```

**Success:** `200`, schema `NameOrigin`.

```json
{
  "id": "201",
  "villageId": "10",
  "sourceId": "20",
  "meaning": "Illustrative documented meaning",
  "explanation": null,
  "dataStatus": "VERIFIED",
  "createdBy": null,
  "createdAt": "2026-11-12T12:00:00.000Z",
  "updatedAt": "2026-11-12T12:00:00.000Z",
  "verifiedBy": "3",
  "verifiedAt": "2026-11-12T12:00:00.000Z",
  "version": 1
}
```

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 CONFLICT`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

## Error responses

All errors use `statusCode`, `code`, `message`, `requestId`, `timestamp` and `path`. DTO errors additionally include `fieldErrors`. The request ID is also exposed through `X-Request-Id`; clients may supply it. The examples below illustrate message structure; field-level validator wording can vary by violated constraint.

```json
{
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Validation failed",
  "requestId": "example-request-id",
  "timestamp": "2026-11-12T12:00:00.000Z",
  "path": "/api/v1/users",
  "fieldErrors": [
    {
      "field": "role",
      "message": "role must be one of the following values: ADMIN, EDITOR, VERIFIER, VIEWER"
    }
  ]
}
```

```json
{
  "statusCode": 401,
  "code": "UNAUTHORIZED",
  "message": "Invalid credentials",
  "requestId": "example-request-id",
  "timestamp": "2026-11-12T12:00:00.000Z",
  "path": "/api/v1/auth/login"
}
```

```json
{
  "statusCode": 403,
  "code": "FORBIDDEN",
  "message": "You cannot change your own role",
  "requestId": "example-request-id",
  "timestamp": "2026-11-12T12:00:00.000Z",
  "path": "/api/v1/users/2/role"
}
```

```json
{
  "statusCode": 404,
  "code": "RESOURCE_NOT_FOUND",
  "message": "User not found",
  "requestId": "example-request-id",
  "timestamp": "2026-11-12T12:00:00.000Z",
  "path": "/api/v1/users/42"
}
```

```json
{
  "statusCode": 409,
  "code": "CONFLICT",
  "message": "Only pending records can be reviewed",
  "requestId": "example-request-id",
  "timestamp": "2026-11-12T12:00:00.000Z",
  "path": "/api/v1/verification/village-names/101/status"
}
```

Additional semantic 400 messages include `Invalid user ID`, `Invalid record ID`, and `Review decision must be VERIFIED, DISPUTED, or REJECTED`. These service errors do not require fieldErrors. The specification includes an error example for every documented status on each operation.

## Audit behavior and transaction boundaries

User creation saves the account and CREATE audit entry using the same transaction manager; password hashing remains Argon2id and occurs before opening the transaction. A real audit foreign-key failure is tested after observing the inserted account inside the transaction, followed by an external query proving that no account or audit row committed. Role/status changes lock the target row and save the update and audit entry through the same TypeORM transaction manager. Reviews lock a pending record, save the decision/reviewer/time, and insert audit within the same transaction. An audit insertion error is propagated so TypeORM can roll back. Mocked tests verify propagation. The independent PostgreSQL integration suite now also verifies real constraint-error rollback for both user updates and both review entities, including unchanged metadata/version after failure.

| Operation                   | entity_type               | action | old_value / new_value                                              |
| --------------------------- | ------------------------- | ------ | ------------------------------------------------------------------ |
| User creation               | AppUser                   | CREATE | null / role and enabled only                                       |
| Role change                 | AppUser                   | UPDATE | previous / resulting role                                          |
| Activation/deactivation     | AppUser                   | UPDATE | previous / resulting enabled                                       |
| VERIFIED or DISPUTED review | VillageName or NameOrigin | VERIFY | previous dataStatus / resulting dataStatus, verifiedBy, verifiedAt |
| REJECTED review             | VillageName or NameOrigin | REJECT | same review fields                                                 |

Audit rows include user_id (the acting user), entity_id (the affected record) and created_at. AuditService automatically takes request_id from the existing validated request context; it matches the response X-Request-Id header. Outside HTTP, a validated explicit ID is accepted or the field is null. Login and failed login do not emit audit entries. User creation now emits CREATE, including creation of ADMIN accounts. ADMIN users can inspect allowlisted audit records through GET /api/v1/audit-logs; see the audit viewer section below. The isolated CLI harness additionally verifies stored fixture records directly. Never share raw rows containing private information.

## Setup and repeatable verification

Configure private database variables and JWT_SECRET locally. AppModule applies migrations at startup with synchronize=false; point it at the intended independently provisioned test database before starting. There is no public bootstrap-admin API: an authorized operator must provision the first ADMIN in that isolated database. A village and source must also exist before collection setup requests. Do not use the shared team database for the write-enabled collection.

`npm.cmd run build` compiles the backend. `npm.cmd test -- --runInBand` runs the Jest suite. `npm.cmd run start:dev` starts the backend with local configuration. Use the [safety guide](postman-test-safety.md) for the three explicit isolation settings, disposable ADMIN protection, runner order and cleanup. Do not export a populated environment or report raw credential-bearing requests.

## Historical evidence and remaining boundaries

The following older snapshots are preserved for provenance. The current TASK 6 Phase D evidence is [recorded separately](browser-auth-security-evidence.md); do not treat the older counts as current.

| Check                      | Evidence                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Build                      | Passed in the local recheck on 2026-11-14                                                                            |
| Jest                       | 18 suites, 154 tests, zero failures in the local recheck on 2026-11-14                                               |
| Updated collection         | 76 requests, 248 assertions, zero failures in an independent PostgreSQL run on 2026-11-12                            |
| Audit and ADMIN protection | Ten audit entries checked; isolated bootstrap unchanged; disposable ADMIN distinct, active and still ADMIN           |
| Cleanup                    | Isolated backend/PostgreSQL stopped and their temporary cluster removed; project .env and docs/Pull Reques unchanged |

The evidence JSON identifies the exact collection SHA256. Results from 29 and 30 October in postman-execution-results.json are historical and must not replace the newer remediation evidence. OpenAPI examples are synthetic; an example is not execution evidence. The new changes remain local pending the owner's review/commit/push.

JWT/RBAC HTTP integration tests using the production guards and real PostgreSQL rollback-injection tests are now implemented; see the security validation guide. Verification is limited to VillageName and NameOrigin; integrating review/audit with other team modules is not demonstrated here. Login now has an IP-based process-local rate limit; other endpoints are not throttled by this change. Explicit browser CORS/Origin and proxy configuration are implemented but default-off; actual production deployment and distributed limiter storage remain separate decisions. Full team integration, deployment and load testing are separate validation work and are not claimed by these results.

## Documentation validation

Validated on 2026-11-14 against the official OpenAPI 3.0 schema: the specification passes structural validation. All eight operations match the implemented controllers, including methods, paths, authentication, required roles and success status codes. All 69 internal references resolve; 52 JSON examples conform to their schemas, and six request examples pass the actual compiled DTO validators. All 19 local documentation links resolve. Secret-pattern and English documentation checks pass.

This is specification and source validation. At that validation date, an interactive Swagger UI or API documentation platform import had not been executed. The team must confirm the documentation tool accepted by the course; this document does not claim validation of other team modules or guarantee a course grade.

## Local Swagger UI validation on 2026-11-19

Swagger UI is available at `/api/docs`, with the exact checked-in contract downloadable at `/api/docs/openapi.json`. Hosting uses a relative `/` server URL; endpoint definitions, authentication requirements and schemas are unchanged. Synthetic 400 examples were corrected to use the relevant email, enabled or ID validation error instead of an unrelated role error. The same-origin server works on the configured application port without duplicating `/api/v1`. No decorators generate a second specification.

Build passed and all 160 Jest tests across 19 suites passed, including six database-free documentation integration tests. OpenAPI validation and all eight controller operation comparisons passed again. Browser testing against an independent disposable PostgreSQL/backend confirmed login, applying a disposable JWT through Authorize, a protected ADMIN read returning 200 with a Bearer header, and 401 without authorization. A refresh cleared the stored authorization. The served JSON matched the source file exactly.

The unchanged Postman collection also passed 76 requests and 248 assertions on that independent database. Documentation adds no Postman replacement or write gate: Swagger Try it out sends real requests, so write demonstrations require an isolated disposable backend. Public documentation deployment policy remains a team decision. No Security Guards or database rollback phase was implemented by this change.

## Backend security validation

See [JWT, RBAC, rollback and rate-limiting validation](backend-security-validation.md) for commands, isolation checks, actual results, test scope and deployment limitations. Login can also return 429 with Retry-After. The security label in this documentation never replaces server-side Guards.

## ADMIN read-only Audit Log Viewer

`GET /api/v1/audit-logs` requires the current database ADMIN role. It returns content/page/size/totalElements/totalPages with default page=1, size=20 and maximum size=100. Filters: actorUserId, entityType, entityId, action, requestId, from and to. All identifiers in this new response are exact strings, independently of the shared global BIGINT parser. See [full audit contract and security boundaries](audit-log-viewer.md) and the existing [OpenAPI specification](authentication-users-verification.openapi.json). Errors: invalid input 400, unauthenticated/disabled 401, forbidden role 403; valid unmatched filters return an empty 200. Existing API contracts above remain unchanged.

## Optional browser authentication HTTP contract

The existing Bearer login request/response above is unchanged. Browser auth is disabled by default and unavailable with 404 until explicitly enabled (the first global rate guard may return 429 before availability checks on login). Production uses HTTPS and private configuration. Full parameter, header, cookie and error examples are in the [single OpenAPI contract](authentication-users-verification.openapi.json); [architecture](authentication-architecture.md) explains the implementation and security boundaries.

| Operation                                     | Authentication / required inputs                                                                                          | Success                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| GET /api/v1/auth/browser/csrf?purpose=login   | Pre-auth; trusted Origin, or the implemented same-origin GET exception. No Authorization header.                          | 200 {csrfToken}; HttpOnly login-purpose CSRF cookie, max 300 seconds.                           |
| POST /api/v1/auth/browser/login               | JSON email/password; trusted Origin; matching signed login-purpose CSRF cookie and X-CSRF-Token. No Authorization header. | 200 {user, expires_in:900, csrfToken}; authentication and session-CSRF cookies. No JWT in JSON. |
| GET /api/v1/auth/browser/csrf?purpose=session | Valid browser cookie and current active account; trusted Origin/same-origin GET exception. No Authorization header.       | 200 {csrfToken}; session CSRF cookie capped by JWT expiry.                                      |
| POST /api/v1/auth/browser/logout              | Valid browser cookie/current account; trusted Origin and matching session-bound CSRF cookie/header. No body required.     | 204; revoke the current registered session, then expire both cookies.                           |

Production cookie names are __Host-qaryati_access and __Host-qaryati_csrf; both use HttpOnly, Secure, SameSite=Lax, Path=/ and no Domain. Signed CSRF values are intentionally returned in JSON; they are not JWTs. Requests must not put tokens into URLs or logs. Browser errors retain the standard error envelope but omit query strings from path. Cookie-authenticated writes across existing endpoints need the same session CSRF and trusted Origin; Bearer behavior is unchanged.

Browser errors include 400 for input/purpose, 401 for unavailable authentication/conflicts, 403 for transport/Origin/CSRF, 404 when disabled and 429 for the shared login budget. Browser login requires application/json. Unsupported content types return HTTP 415 with code UNSUPPORTED_MEDIA_TYPE and message JSON required, using the existing safe error envelope, matching Request ID and Cache-Control: no-store. Cookie-authenticated writes use the same mapping; Bearer content-type behavior is unchanged.

Swagger intentionally sends requests with credentials=omit and remains a Bearer demonstration client. Cookie security schemes describe the protocol; Swagger cannot establish the browser session merely by filling Authorize fields. Do not paste browser JWTs into it. Real-browser evidence and untested React/public-deployment boundaries are in [the security evidence document](browser-auth-security-evidence.md).

## Verification identity and concurrency evidence

See [Verification data integrity](verification-data-integrity.md) for the reproduced adjacent-BIGINT defect, the narrow field update and deterministic real PostgreSQL lock tests. Historical validation reports are not overwritten.


## Browser session restoration

`GET /api/v1/auth/browser/session` is the approved cookie-only read extension. It requires the existing enabled browser-authentication policy, a valid Browser JWT, an active PostgreSQL session and a currently enabled account. Bearer-only and combined Cookie/Bearer requests are rejected with the existing generic 401 envelope. The endpoint returns `{ "user": { "id": "42", "username": "sample_viewer", "email": "viewer@example.test", "role": "VIEWER" }, "expiresAt": 1795421700 }`; `expiresAt` is a NumericDate in seconds, not a renewed lifetime. No JWT, hash or CSRF secret is returned, no session is created/extended, and no cookie is rotated. Existing Request ID and no-store policy apply to success and error responses. Login contracts and default-disabled browser authentication are unchanged. See [frontend integration coverage](../frontend/INTEGRATION.md).
