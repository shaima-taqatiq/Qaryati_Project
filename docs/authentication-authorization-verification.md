# Qaryati — Authentication, Authorization, User Management, Verification & Audit Logging

## Individual Backend Contribution Documentation

**Student Name:** Diala Samer Mohammad Bakeer  
**Project:** Qaryati — Palestinian Villages Knowledge Platform  
**Contribution Area:** Backend Development — Authentication, Authorization, User Management, Verification & Audit Logging  
**Development Branch:** `feature/diala-auth-users-verification`  
**Technology Stack:** Node.js, NestJS, TypeScript, PostgreSQL, TypeORM, JWT, Argon2id, Jest

---

This contribution narrative retains earlier implementation-stage results and original contributor/branch information. For current dated results, use the [validation evidence index](backend-validation-index.md); do not interpret its older counts as the latest execution.

For the complete endpoint schemas, request/response examples and current evidence, see [Authentication, Users and Verification API reference](authentication-users-verification-api.md) and [OpenAPI 3.0.3](authentication-users-verification.openapi.json).

## 1. Contribution Overview

This document presents the individual backend contributions developed by **Diala Samer Mohammad Bakeer** for the Qaryati project.

Qaryati is a Palestinian Villages Knowledge Platform designed to organize and manage information about Palestinian villages, including village names, name origins, and other related historical and geographical information.

The backend is developed using **Node.js with the NestJS framework and TypeScript**. PostgreSQL is used for relational data storage, while TypeORM provides database interaction and transaction management.

My individual implementation focuses on the security, user administration, verification, and audit logging components of the platform.

### Main Responsibilities

- Implementing JWT-based authentication.
- Implementing Role-Based Access Control (RBAC).
- Developing user account creation and management.
- Implementing account activation and deactivation controls.
- Developing verification workflows for village names and name origins.
- Implementing transactional audit logging for supported operations.
- Writing automated unit tests using Jest.
- Performing API testing and database verification.
- Maintaining development work on a dedicated GitHub feature branch.

These components provide a foundation for secure access, controlled data verification, and traceability within the Qaryati platform.

---

## 2. Technologies and Tools

| Technology         | Purpose                                                       |
| ------------------ | ------------------------------------------------------------- |
| Node.js            | Runtime environment for executing the backend application     |
| NestJS             | Backend framework for building modular REST APIs              |
| TypeScript         | Programming language used for backend development             |
| PostgreSQL         | Relational database management system                         |
| TypeORM            | Object-relational mapping and database transaction management |
| JWT                | Token-based authentication                                    |
| Argon2id           | Secure password hashing                                       |
| Jest               | Automated unit testing                                        |
| Git                | Source code version control                                   |
| GitHub             | Team collaboration and contribution tracking                  |
| Visual Studio Code | Development environment                                       |

### 2.1 Backend Architecture

The implementation follows the modular architecture provided by NestJS.

The main modules involved in my contribution are:

- **AuthModule:** Handles user authentication and JWT generation.
- **UsersModule:** Manages user accounts, roles, and account status.
- **VerificationModule:** Manages verification decisions for supported records.
- **AuditModule:** Records selected system operations for traceability.

The implementation also uses reusable guards, decorators, DTOs, and TypeORM entities.

---

## 3. Authentication

Authentication ensures that only users with valid credentials can access protected resources.

### 3.1 Login API

**HTTP Method:** `POST`  
**Endpoint:** `/api/v1/auth/login`  
**Access:** Public

**Example Request:**

```json
{
  "email": "user@example.com",
  "password": "<set-local-test-password>"
}
```

**Example Successful Response:**

```json
{
  "access_token": "<jwt-token>",
  "token_type": "Bearer",
  "expires_in": 900,
  "user": {
    "id": "1",
    "username": "exampleuser",
    "email": "user@example.com",
    "role": "VIEWER"
  }
}
```

### 3.2 Authentication Process

The authentication process performs the following operations:

1. Receives the user's email address and password.
2. Trims and lowercases the email; the password is preserved unchanged.
3. Searches for the user in PostgreSQL.
4. Performs exactly one Argon2 verification: the stored hash for an existing account (including a disabled account), or a valid precomputed dummy Argon2id hash when no account exists. No dummy password is hashed during the request and no dummy database user is created.
5. Rejects a missing account, a disabled account or a failed password verification with the same `401 Invalid credentials` response. A dummy verification can never authenticate a missing account. Unexpected lookup/verifier errors remain operational failures handled by the safe exception filter.
6. Issues a JWT only for an existing, enabled account with a correct password.
7. The existing Bearer login returns the token and allowlisted user information. The Browser login uses the same credential path, sets an HttpOnly cookie and never returns its JWT in JSON.

Invalid credentials and disabled accounts result in HTTP `401 Unauthorized`.

The shared rate-limit guard and relevant Browser Origin/CSRF checks reject requests before credential verification where applicable. The mitigation equalizes expensive verification work; it does not promise constant HTTP response time. See [the credential-work policy and limitations](login-timing-mitigation.md).

### 3.3 JWT Authentication

Existing Bearer API clients authenticate with the following header (the optional default-off browser Cookie flow is documented separately):

```http
Authorization: Bearer <jwt-token>
```

The JWT contains the user's identifier and role.

The authentication guard validates the token and retrieves the current user from the database to check the account's current status and permissions.

The configured access token lifetime is **900 seconds (15 minutes)**.

---

## 4. Authorization and Role-Based Access Control

Role-Based Access Control (RBAC) restricts operations according to the authenticated user's role.

### 4.1 Supported Roles

| Role     | Description                                                                 |
| -------- | --------------------------------------------------------------------------- |
| ADMIN    | Manages user accounts and reviews supported verification records            |
| EDITOR   | Accesses editorial operations according to the permissions of each endpoint |
| VERIFIER | Reviews supported verification records                                      |
| VIEWER   | Accesses permitted resources without administrative privileges              |

### 4.2 Authorization Implementation

Authorization is implemented using NestJS guards and role decorators.

Protected endpoints require authentication, while role-restricted endpoints verify that the user has an allowed role.

For example:

- User management endpoints require the `ADMIN` role.
- Verification endpoints allow `ADMIN` and `VERIFIER`.
- Users without the required role cannot perform restricted operations.

Authorization is enforced in the backend rather than relying only on frontend restrictions.

### 4.3 Administrative Security Restrictions

The user management service prevents administrators from:

- Changing their own role.
- Changing their own account status, including self-activation, through the status endpoint.
- Bypassing self-management protection with equivalent leading-zero IDs such as `02` and `2`.

These restrictions help reduce accidental or unauthorized administrative changes.

---

## 5. User Management

The User Management component provides APIs for creating and managing user accounts.

**Base Endpoint:** `/api/v1/users`  
**Required Role:** `ADMIN`

### 5.1 User Management Endpoints

| Method | Endpoint                   | Description                      |
| ------ | -------------------------- | -------------------------------- |
| POST   | `/api/v1/users`            | Create a new user                |
| GET    | `/api/v1/users`            | Retrieve all users               |
| GET    | `/api/v1/users/:id`        | Retrieve a specific user         |
| PATCH  | `/api/v1/users/:id/role`   | Update a user's role             |
| PATCH  | `/api/v1/users/:id/status` | Enable or disable a user account |

### 5.2 Create User

**Endpoint:** `POST /api/v1/users`

**Example Request:**

```json
{
  "username": "exampleuser",
  "email": "user@example.com",
  "password": "<set-local-test-password>",
  "role": "VIEWER"
}
```

The service:

- Normalizes the username and email.
- Checks for existing usernames and email addresses.
- Hashes passwords using Argon2id.
- Creates the user record and a CREATE audit entry in one PostgreSQL transaction. The acting ADMIN ID comes from the authenticated request; audit metadata is restricted to role and enabled status.
- Returns the created user without exposing the password hash.

Successful creation returns HTTP `201 Created`.

Duplicate usernames or email addresses result in HTTP `409 Conflict`.

### 5.3 Retrieve Users

**Retrieve All Users:**

`GET /api/v1/users`

Returns the available user records ordered by creation date.

**Retrieve a Specific User:**

`GET /api/v1/users/:id`

Returns the requested user or HTTP `404 Not Found` if the account does not exist.

### 5.4 Update User Role

**Endpoint:** `PATCH /api/v1/users/:id/role`

**Example Request:**

```json
{
  "role": "EDITOR"
}
```

Supported role values:

- `ADMIN`
- `EDITOR`
- `VERIFIER`
- `VIEWER`

The operation:

1. Validates the requested role.
2. Prevents an administrator from modifying their own role.
3. Retrieves the target user within a database transaction.
4. Applies a pessimistic write lock.
5. Updates the role.
6. Records the previous and new role values in the audit log.

### 5.5 Update User Status

**Endpoint:** `PATCH /api/v1/users/:id/status`

**Example Request:**

```json
{
  "enabled": false
}
```

The endpoint allows an administrator to enable or disable another user's account.

The operation validates the requested status, applies the update inside a transaction, and records the change in the audit log.

Disabled users cannot log in and are rejected when attempting to access protected endpoints.

---

## 6. Verification Workflow

The Verification component allows authorized users to review supported village-related records.

### 6.1 Verification Endpoints

**Base Endpoint:** `/api/v1/verification`  
**Required Roles:** `ADMIN` or `VERIFIER`

| Method | Endpoint                                        | Description           |
| ------ | ----------------------------------------------- | --------------------- |
| PATCH  | `/api/v1/verification/village-names/:id/status` | Review a village name |
| PATCH  | `/api/v1/verification/name-origins/:id/status`  | Review a name origin  |

### 6.2 Verification Statuses

The system supports the following statuses:

| Status   | Meaning                            |
| -------- | ---------------------------------- |
| PENDING  | Record is awaiting review          |
| VERIFIED | Record has been accepted           |
| DISPUTED | Record has been marked as disputed |
| REJECTED | Record has been rejected           |

Only records currently marked `PENDING` can be reviewed.

### 6.3 Verification Request

**Example Request:**

```json
{
  "status": "VERIFIED"
}
```

Allowed review decisions are:

- `VERIFIED`
- `DISPUTED`
- `REJECTED`

The `PENDING` status is not accepted as a review decision.

### 6.4 Verification Process

The verification workflow performs the following operations:

1. Validates the record identifier and requested decision.
2. Starts a database transaction.
3. Retrieves the target record using a pessimistic write lock.
4. Checks that the record exists.
5. Ensures the current status is `PENDING`.
6. Updates the verification status.
7. Records the reviewing user's identifier.
8. Records the verification timestamp.
9. Saves the updated record.
10. Creates an audit entry within the same transaction.

### 6.5 Verification Restrictions

The implementation enforces these rules:

- Only `ADMIN` and `VERIFIER` users can access verification endpoints.
- Record identifiers must be canonical positive decimal PostgreSQL BIGINT values, at most `9223372036854775807`; invalid values return 400 before a transaction.
- Review decisions must be valid.
- Nonexistent records return HTTP `404 Not Found`.
- Previously reviewed records return HTTP `409 Conflict`.
- Pessimistic locking helps prevent conflicting concurrent review operations.

---

## 7. Audit Logging

Audit Logging provides traceability for selected operations performed in the application.

The implementation uses the PostgreSQL table:

`audit_log`

### 7.1 Audit Log Structure

| Field       | Description                                     |
| ----------- | ----------------------------------------------- |
| id          | Unique audit entry identifier                   |
| user_id     | Identifier of the user performing the operation |
| entity_type | Type of entity being modified                   |
| entity_id   | Identifier of the affected record               |
| action      | Type of recorded operation                      |
| old_value   | Previous values stored as JSONB                 |
| new_value   | Updated values stored as JSONB                  |
| request_id  | Optional request correlation identifier         |
| created_at  | Timestamp of the audit entry                    |

### 7.2 Supported Audit Actions

The audit action enumeration includes:

- `CREATE`
- `UPDATE`
- `VERIFY`
- `REJECT`
- `DELETE`
- `LOGIN_FAILED`

These values describe the supported action types in the audit model. Not all action types are currently integrated with application operations.

### 7.3 Implemented Audit Logging

The current implementation records:

- ADMIN-created users (`CREATE`), with role and enabled metadata only.
- Village name verification decisions.
- Name origin verification decisions.
- User role changes.
- User account status changes.

Verification decisions use the `VERIFY` action, except rejected records, which use `REJECT`.

Role and account status changes use the `UPDATE` action.

### 7.4 Transactional Audit Logging

Audit entries are saved using the same TypeORM transaction manager as the associated database update.

This ensures that the business operation and its audit entry participate in the same database transaction.

If audit insertion fails, the transaction fails and the business update is not committed.

This design improves data consistency and supports investigation of important changes.

### 7.5 Audit Data Examples

**User Role Update:**

```json
{
  "entityType": "AppUser",
  "entityId": "1",
  "action": "UPDATE",
  "oldValue": {
    "role": "EDITOR"
  },
  "newValue": {
    "role": "VIEWER"
  }
}
```

**Verification Decision:**

```json
{
  "entityType": "NameOrigin",
  "entityId": "2",
  "action": "VERIFY",
  "oldValue": {
    "dataStatus": "PENDING"
  },
  "newValue": {
    "dataStatus": "VERIFIED"
  }
}
```

These examples illustrate the recorded change data rather than complete database rows.

---

## 8. Error Handling and Security

The implementation uses NestJS exceptions to return appropriate HTTP error responses.

| HTTP Status      | Description                                                     |
| ---------------- | --------------------------------------------------------------- |
| 400 Bad Request  | Invalid identifiers, roles, statuses, or verification decisions |
| 401 Unauthorized | Invalid login credentials or unauthenticated access             |
| 403 Forbidden    | Insufficient permissions or prohibited self-management          |
| 404 Not Found    | Requested user or verification record does not exist            |
| 409 Conflict     | Duplicate user information or previously reviewed records       |

### Security Measures

The implementation includes:

- Argon2id password hashing.
- JWT-based authentication.
- Database checks for current user status.
- Role-based access restrictions.
- Prevention of selected unsafe self-management operations.
- Input validation through DTOs and service checks.
- Database transactions for sensitive updates.
- Pessimistic locking during user management and verification changes.
- Audit logging for supported operations.

---

## 9. Automated Testing

### 9.1 Current test suites

Authentication, Users and Verification coverage is located in:

- src/auth/auth.service.spec.ts: login success/failure, normalization, disabled accounts and safe responses.
- src/users/users.service.spec.ts: roles/status, self-protection, equivalent IDs, invalid IDs and audit propagation.
- src/users/dto/create-user.dto.spec.ts: trimmed username validation and preserved password whitespace.
- src/verification/verification.service.spec.ts: decisions, pending-only transitions, metadata, audit errors and both record-ID boundary paths.
- src/audit/audit.service.spec.ts: audit manager usage, optional fields and propagated failures.
- postman/collection-safety.spec.ts: offline execution of exported safety scripts, isolation requirements, disposable ADMIN protection and empty exported secrets.

### 9.2 Verified results

| Check                                 | Result                                            | Verification date |
| ------------------------------------- | ------------------------------------------------- | ----------------- |
| Complete project Jest suite           | 18 suites, 154 tests passed; zero failures        | 2026-11-14        |
| Build                                 | Passed                                            | 2026-11-14        |
| Updated Postman collection via Newman | 76 requests, 248 assertions passed; zero failures | 2026-11-12        |

These are different test layers: 154 is the complete project Jest count, not an individual contribution count. The 27-service-test and 65-project-test totals from the initial implementation are historical. The later 71-request/234-assertion report and the 63-request Desktop report are also historical. The sanitized API evidence for that earlier stage is in [postman-isolated-remediation-results.json](postman-isolated-remediation-results.json), with collection fingerprint and database safety checks. Use the [validation evidence index](backend-validation-index.md) for later executions.

### 9.3 Commands and limitations

`npm.cmd run build` builds the project. `npm.cmd test -- --runInBand` runs the complete Jest suite. A single spec path can be appended to run a focused suite.

Service tests use mocked dependencies; the Postman safety suite is offline. The separate Newman run exercised an independent temporary PostgreSQL cluster, including writes and audit checks, and cleaned up that cluster afterward. It did not use the shared project database. Subsequent security work added production JWT/RBAC guard tests over HTTP and an independent PostgreSQL rollback suite; see the security validation guide for current evidence. Full team integration and load testing are not proven by these checks.

See [the safety and cleanup instructions](postman-test-safety.md) before any write-enabled API run. Never export runtime credentials or tokens.

---

## 10. GitHub Contribution Evidence

**GitHub Repository:**  
https://github.com/shaima-taqatiq/Qaryati_Project

**Development Branch:**  
`feature/diala-auth-users-verification`

The development work was organized into separate Git commits for:

- Authentication implementation.
- JWT authorization and RBAC.
- User account management.
- User role and account status management.
- Verification workflow.
- Audit logging.
- Automated testing.

### Automated Testing Commit

`1103dd8 — test: add unit tests for auth users verification and audit`

The dedicated development branch provides a traceable record of the implementation and supports code review before integration into the main project branch.

---

## 11. Scope and Limitations

The current verification workflow supports:

- `VillageName`
- `NameOrigin`

Other record types require additional integration when needed. The global BIGINT-to-Number parser remains unchanged; its large-ID precision limitation is documented in the API reference.

Audit logging currently covers ADMIN-created users, verification decisions and user role/status updates. It does not yet cover every possible application action.

The existing request context automatically supplies the validated `request_id` for these audited HTTP operations. Background calls require an explicit safe ID for correlation; otherwise the field remains null.

The implementation provides backend security and verification functionality. It does not represent the complete Qaryati platform or the contributions of other team members.

---

## 12. Conclusion

My individual contribution to Qaryati focuses on building secure and maintainable backend components using **Node.js, NestJS, TypeScript, PostgreSQL, and TypeORM**.

The implementation provides JWT authentication, role-based authorization, user administration, controlled verification workflows, and transactional audit logging.

The earlier implementation-stage verification recorded **154 tests across 18 project Jest suites** and the build, plus **76 Postman requests and 248 assertions** against an independent temporary PostgreSQL cluster. These historical results remain unchanged; see the [validation evidence index](backend-validation-index.md) for the later, separately executed regressions.

The work is maintained on a dedicated GitHub feature branch, allowing the development history, implementation, and testing evidence to be reviewed independently.

---

**Prepared by:** Diala Samer Mohammad Bakeer  
**Contribution Area:** Backend Development — Authentication, Authorization, User Management, Verification & Audit Logging  
**Project:** Qaryati — Palestinian Villages Knowledge Platform

## Backend security follow-up

The dated initial totals above remain historical. Current security checks, dedicated PostgreSQL isolation requirements and login throttling are described in [backend-security-validation.md](backend-security-validation.md).

## TASK 6 authentication transport extension

Existing Bearer Login, role checks, user/verification transactions and audit behavior are retained. Browser Cookie authentication is implemented but disabled by default, with HTTPS, exact trusted Origins and session-bound signed CSRF. See [architecture](authentication-architecture.md), [HTTP contract](authentication-users-verification-api.md), [ADRs 004-006](adr/004-dual-authentication-transports.md) and [actual Phase D evidence](browser-auth-security-evidence.md). The Phase D/E results describe the earlier cookie-authentication stage. The current local implementation additionally uses [registered access sessions](access-session-management.md): logout revokes the current session, logout-all revokes all sessions, and deactivation revokes them atomically with status and Audit. Requests already authorized may finish. There are no refresh tokens; frontend/deployment certification remains unclaimed.
