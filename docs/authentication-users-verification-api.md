# Qaryati Authentication, Users and Verification API reference

**Owner:** Diala Samer Mohammad Bakeer. **Scope:** implemented authentication, user management, verification and their audit effects. This reference describes the current local remediation working tree; it is not a claim that the new changes have been merged or deployed.

- [OpenAPI 3.0.3 specification](authentication-users-verification.openapi.json): import into Swagger UI or a compatible OpenAPI documentation tool, including API-Dog where supported. Team agreement on the submission documentation tool remains a team decision.
- [Implementation and security overview](authentication-authorization-verification.md).
- [Postman isolation, fixture lifecycle and cleanup](postman-test-safety.md).
- [Sanitized isolated API execution evidence](postman-isolated-remediation-results.json).

## Connection, authentication and roles

The default origin is `http://localhost:3000`; `PORT` can override it. All paths below already contain `/api/v1`. In the Postman environment, `base_url` includes that prefix, for example `http://localhost:3000/api/v1`. Do not append it twice. There is no additional global prefix in main.ts.

Send JSON bodies with `Content-Type: application/json`. All non-public operations require:

`Authorization: Bearer <access-token>`

Login issues an HS256 token with `sub`, `role`, `iat` and `exp`, valid for 900 seconds. The server verifies signature/expiration, then reloads the user and checks current enabled status and database role. JWT claims do not keep an old role authoritative after a role change. Missing, invalid or expired tokens, and disabled accounts, are rejected. `JWT_SECRET` must be privately configured and at least 32 characters; `JWT_EXPIRES_IN` is not read by the current fixed-lifetime configuration.

| Operation                             | ADMIN | EDITOR | VERIFIER | VIEWER |
| ------------------------------------- | ----- | ------ | -------- | ------ |
| Manage users                          | Yes   | No     | No       | No     |
| Review VillageName/NameOrigin         | Yes   | No     | Yes      | No     |
| Read villages and their names/origins | Yes   | Yes    | Yes      | Yes    |
| Create/edit village information       | Yes   | Yes    | No       | No     |

Village CRUD belongs to the other module and is documented in [the P1 reference](api-reference.md). The eight operations below are the Authentication, Users and Verification HTTP surface. There is no registration, password-reset, refresh-token, logout, audit-listing or user-deletion endpoint in this implementation.

## Conventions and response schemas

All examples are illustrative, not existing records, test accounts or live responses. Replace credential placeholders privately. They must never be used as deployment defaults.

Request bodies reject unknown properties. DTO errors return 400 with fieldErrors. Valid-but-absent user/review IDs return 404. User IDs normalize leading zeros; review IDs reject leading zeros. Both are positive PostgreSQL BIGINT values at most `9223372036854775807`.

The current global pg parser converts BIGINT to Number. User and review entity responses therefore may expose numeric IDs, while login IDs and assigned review metadata can be strings. The OpenAPI response schemas explicitly allow the current representations; clients should treat IDs as opaque. Values above JavaScript's safe-number limit remain a shared precision limitation. The new record-ID validator preserves the input string but does not repair that global database-read behavior.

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

Username and email must be unique. The new account is enabled. No password hash is returned. User creation does not currently create an audit record.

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

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/users/{id}/status

Activate or deactivate another account. **Access:** ADMIN with Bearer JWT.

Use enabled=true to reactivate. Every self-status change is prohibited, including self-activation, and returns 403 with You cannot change your own account status. The update and UPDATE audit entry share one transaction. Disabled users cannot log in or use an existing JWT.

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

**Expected error statuses:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`. See the shared examples below. Unexpected failures return a sanitized `500 INTERNAL_SERVER_ERROR`.

### PATCH /api/v1/verification/village-names/{id}/status

Review a pending village name. **Access:** ADMIN or VERIFIER with Bearer JWT.

Only PENDING records may transition to VERIFIED, DISPUTED or REJECTED. The response is the saved entity, not the nested village-name mapper DTO. verifiedBy and verifiedAt are assigned by the server. DISPUTED uses audit action VERIFY; REJECTED uses REJECT. Repeat review returns 409.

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
  "id": 101,
  "villageId": 10,
  "sourceId": 20,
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

Only PENDING records may transition to VERIFIED, DISPUTED or REJECTED. The response is the saved entity. Review metadata and the audit entry are saved in the same transaction. A previously reviewed record returns 409.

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
  "id": 201,
  "villageId": 10,
  "sourceId": 20,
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

Role/status changes lock the target row and save the update and audit entry through the same TypeORM transaction manager. Reviews lock a pending record, save the decision/reviewer/time, and insert audit within the same transaction. An audit insertion error is propagated so TypeORM can roll back. Mocked tests verify propagation; a real PostgreSQL rollback-injection integration test has not been implemented.

| Operation                   | entity_type               | action | old_value / new_value                                              |
| --------------------------- | ------------------------- | ------ | ------------------------------------------------------------------ |
| Role change                 | AppUser                   | UPDATE | previous / resulting role                                          |
| Activation/deactivation     | AppUser                   | UPDATE | previous / resulting enabled                                       |
| VERIFIED or DISPUTED review | VillageName or NameOrigin | VERIFY | previous dataStatus / resulting dataStatus, verifiedBy, verifiedAt |
| REJECTED review             | VillageName or NameOrigin | REJECT | same review fields                                                 |

Audit rows include user_id, entity_id and created_at. request_id is optional and is not populated by the current service call sites. Login, failed login and user creation do not emit audit entries despite additional action values in the enum. There is no audit HTTP endpoint. Review only the relevant fixture IDs using a read-only database session; see the safety guide. Never share raw rows containing private information.

## Setup and repeatable verification

Configure private database variables and JWT_SECRET locally. AppModule applies migrations at startup with synchronize=false; point it at the intended independently provisioned test database before starting. There is no public bootstrap-admin API: an authorized operator must provision the first ADMIN in that isolated database. A village and source must also exist before collection setup requests. Do not use the shared team database for the write-enabled collection.

`npm.cmd run build` compiles the backend. `npm.cmd test -- --runInBand` runs the Jest suite. `npm.cmd run start:dev` starts the backend with local configuration. Use the [safety guide](postman-test-safety.md) for the three explicit isolation settings, disposable ADMIN protection, runner order and cleanup. Do not export a populated environment or report raw credential-bearing requests.

## Verified evidence and remaining boundaries

| Check                      | Evidence                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Build                      | Passed in the local recheck on 2026-11-14                                                                            |
| Jest                       | 18 suites, 154 tests, zero failures in the local recheck on 2026-11-14                                               |
| Updated collection         | 76 requests, 248 assertions, zero failures in an independent PostgreSQL run on 2026-11-12                            |
| Audit and ADMIN protection | Ten audit entries checked; isolated bootstrap unchanged; disposable ADMIN distinct, active and still ADMIN           |
| Cleanup                    | Isolated backend/PostgreSQL stopped and their temporary cluster removed; project .env and docs/Pull Reques unchanged |

The evidence JSON identifies the exact collection SHA256. Results from 29 and 30 October in postman-execution-results.json are historical and must not replace the newer remediation evidence. OpenAPI examples are synthetic; an example is not execution evidence. The new changes remain local pending the owner's review/commit/push.

Independent Guards unit tests and PostgreSQL rollback-injection tests remain optional unimplemented improvements. Verification is limited to VillageName and NameOrigin; integrating review/audit with other team modules is not demonstrated here. CORS and rate limiting are not configured in the current bootstrap; deployment policy requires team agreement. Full team integration, deployment and load testing are separate validation work and are not claimed by these results.

## Documentation validation

Validated on 2026-11-14 against the official OpenAPI 3.0 schema: the specification passes structural validation. All eight operations match the implemented controllers, including methods, paths, authentication, required roles and success status codes. All 69 internal references resolve; 52 JSON examples conform to their schemas, and six request examples pass the actual compiled DTO validators. All 19 local documentation links resolve. Secret-pattern and English documentation checks pass.

This is specification and source validation. An interactive Swagger UI or API documentation platform import was not executed. The team must confirm the documentation tool accepted by the course; this document does not claim validation of other team modules or guarantee a course grade.
