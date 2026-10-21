# Qaryati — Authentication, Authorization, User Management, Verification & Audit Logging

## Individual Backend Contribution Documentation

**Student Name:** Diala Samer Mohammad Bakeer  
**Project:** Qaryati — Palestinian Villages Knowledge Platform  
**Contribution Area:** Backend Development — Authentication, Authorization, User Management, Verification & Audit Logging  
**Development Branch:** `feature/diala-auth-users-verification`  
**Technology Stack:** Node.js, NestJS, TypeScript, PostgreSQL, TypeORM, JWT, Argon2id, Jest

---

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
  "password": "your-password"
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
2. Removes unnecessary spaces and converts the email to lowercase.
3. Searches for the user in PostgreSQL.
4. Checks whether the account exists and is enabled.
5. Verifies the submitted password against the stored Argon2id password hash.
6. Generates a JWT access token after successful authentication.
7. Returns the token and selected user information without exposing the password hash.

Invalid credentials and disabled accounts result in HTTP `401 Unauthorized`.

### 3.3 JWT Authentication

Protected API requests require a Bearer token in the authorization header:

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
- Disabling their own account through the implemented status management endpoint.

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
  "password": "your-password",
  "role": "VIEWER"
}
```

The service:

- Normalizes the username and email.
- Checks for existing usernames and email addresses.
- Hashes passwords using Argon2id.
- Creates the user record in PostgreSQL.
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
- Record identifiers must be positive integers.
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

Automated unit tests were developed using **Jest** and **NestJS Testing**.

The tests use mocked dependencies where appropriate, allowing service behavior to be tested without modifying production database records.

### 9.1 Individual Unit Tests

| Component                  | Tests Passed |
| -------------------------- | -----------: |
| AuthService                |            6 |
| UsersService               |            8 |
| VerificationService        |           10 |
| AuditService               |            3 |
| **Total Individual Tests** |       **27** |

### 9.2 Complete Project Test Results

The complete project unit test suite was executed successfully.

| Metric       | Result     |
| ------------ | ---------- |
| Test Suites  | 16 passed  |
| Tests        | 65 passed  |
| Failed Tests | 0          |
| Build        | Successful |

### 9.3 Testing Commands

**Build the project:**

```powershell
npm.cmd run build
```

**Run all unit tests:**

```powershell
npm.cmd test -- --runInBand
```

**Run Authentication tests:**

```powershell
npm.cmd test -- --runInBand src/auth/auth.service.spec.ts
```

**Run User Management tests:**

```powershell
npm.cmd test -- --runInBand src/users/users.service.spec.ts
```

**Run Verification tests:**

```powershell
npm.cmd test -- --runInBand src/verification/verification.service.spec.ts
```

**Run Audit Logging tests:**

```powershell
npm.cmd test -- --runInBand src/audit/audit.service.spec.ts
```

### 9.4 Test Coverage Areas

The implemented unit tests cover:

**Authentication**

- Nonexistent users.
- Disabled accounts.
- Incorrect passwords.
- Email normalization.
- Successful JWT generation.
- Prevention of token generation after invalid credentials.

**User Management**

- Prevention of self-role changes.
- Prevention of self-account deactivation.
- Invalid role handling.
- Invalid account status handling.
- Nonexistent user handling.
- Role updates and audit recording.
- Account status updates and audit recording.
- Error propagation when audit insertion fails.

**Verification**

- Invalid record identifiers.
- Invalid review decisions.
- Nonexistent records.
- Prevention of repeated reviews.
- Successful verification.
- Rejection decisions.
- Disputed decisions.
- Audit recording.
- Error propagation when audit insertion fails.

**Audit Logging**

- Recording audit entries.
- Handling optional audit fields.
- Propagating database errors.

### 9.5 Testing Limitations

Unit tests validate the behavior of the implemented services using mocked dependencies.

They do not independently prove PostgreSQL transaction rollback behavior or full end-to-end authorization.

Manual API and PostgreSQL checks were also performed during development to verify selected operations.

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

Other record types require additional integration when needed.

Audit logging currently covers verification decisions and user role/status updates. It does not yet cover every possible application action.

The audit model includes an optional `request_id` field, but the implemented operations do not currently populate it.

The implementation provides backend security and verification functionality. It does not represent the complete Qaryati platform or the contributions of other team members.

---

## 12. Conclusion

My individual contribution to Qaryati focuses on building secure and maintainable backend components using **Node.js, NestJS, TypeScript, PostgreSQL, and TypeORM**.

The implementation provides JWT authentication, role-based authorization, user administration, controlled verification workflows, and transactional audit logging.

Automated testing was also completed for the implemented services, with **27 individual unit tests passing** and **65 tests passing across the complete project unit test suite**.

The work is maintained on a dedicated GitHub feature branch, allowing the development history, implementation, and testing evidence to be reviewed independently.

---

**Prepared by:** Diala Samer Mohammad Bakeer  
**Contribution Area:** Backend Development — Authentication, Authorization, User Management, Verification & Audit Logging  
**Project:** Qaryati — Palestinian Villages Knowledge Platform
