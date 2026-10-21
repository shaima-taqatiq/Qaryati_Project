# Qaryati — Authentication, User Management, Verification & Audit Logging

## Individual Contribution Documentation

**Student Name:** Diala Samer Mohammad Bakeer  
**Team Member:** Person 2  
**Project:** Qaryati — Palestinian Villages Knowledge Platform  
**Development Branch:** `feature/diala-auth-users-verification`  
**Technology Stack:** NestJS, TypeScript, PostgreSQL, TypeORM, JWT, Argon2id, Jest

---

## 1. Contribution Overview

This document describes the backend components developed by **Diala Samer Mohammad Bakir** as Person 2 of the Qaryati development team.

My responsibilities include:

- JWT-based authentication.
- Role-based access control (RBAC).
- User account creation and management.
- Verification workflows for village names and name origins.
- Transactional audit logging for verification decisions and user role/status changes.
- Unit testing of the implemented components.

The implementation is maintained on a dedicated GitHub feature branch to support individual contribution tracking and team collaboration.

## 2. Authentication

### 2.1 Login Endpoint

**Method:** `POST`  
**Endpoint:** `/api/v1/auth/login`  
**Access:** Public

Request example:

```json
{
  "email": "user@example.com",
  "password": "your-password"
}
```

Successful response structure:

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

The authentication process normalizes the email address, retrieves the user's password hash, verifies the password using Argon2, and generates a JWT for an active account.

Invalid credentials and disabled accounts are rejected with HTTP `401 Unauthorized`.

### 2.2 JWT Authentication

Protected endpoints require the following header:

`Authorization: Bearer <jwt-token>`

JWT tokens contain the user identifier and role. The authentication guard also retrieves the current user from the database to validate account status and current permissions.

## 3. Role-Based Access Control (RBAC)

The system defines four roles:

| Role     | Responsibility                                              |
| -------- | ----------------------------------------------------------- |
| ADMIN    | Manage user accounts and review verification records        |
| EDITOR   | Editorial access according to protected endpoint policies   |
| VERIFIER | Review supported verification records                       |
| VIEWER   | General authenticated access according to endpoint policies |

Authorization is enforced on the backend using guards and role decorators.

An ADMIN cannot change their own role or disable their own account through the implemented management endpoints.

## 4. User Management API

**Base path:** `/api/v1/users`  
**Required role:** `ADMIN`

| Method | Endpoint                   | Description                  |
| ------ | -------------------------- | ---------------------------- |
| POST   | `/api/v1/users`            | Create a user                |
| GET    | `/api/v1/users`            | List users                   |
| GET    | `/api/v1/users/:id`        | Retrieve a user              |
| PATCH  | `/api/v1/users/:id/role`   | Update a user's role         |
| PATCH  | `/api/v1/users/:id/status` | Enable or disable an account |

### 4.1 Create User

`POST /api/v1/users`

Example request:

```json
{
  "username": "exampleuser",
  "email": "user@example.com",
  "password": "your-password",
  "role": "VIEWER"
}
```

Passwords are hashed using Argon2id before storage.

The service checks for existing usernames and email addresses and handles database uniqueness conflicts.

Successful creation returns HTTP `201 Created`. The response excludes the password hash.

### 4.2 Update User Role

`PATCH /api/v1/users/:id/role`

Example request:

```json
{
  "role": "EDITOR"
}
```

Allowed roles are `ADMIN`, `EDITOR`, `VERIFIER`, and `VIEWER`.

The service prevents self-role modification and records successful role changes in the audit log.

### 4.3 Update User Status

`PATCH /api/v1/users/:id/status`

Example request:

```json
{
  "enabled": false
}
```

The endpoint allows an administrator to enable or disable another user's account.

Disabled accounts cannot log in, and protected requests validate the account's current enabled status.

## 5. Verification Workflow

**Base path:** `/api/v1/verification`  
**Required roles:** `ADMIN` or `VERIFIER`

| Method | Endpoint                                        | Description           |
| ------ | ----------------------------------------------- | --------------------- |
| PATCH  | `/api/v1/verification/village-names/:id/status` | Review a village name |
| PATCH  | `/api/v1/verification/name-origins/:id/status`  | Review a name origin  |

Example request:

```json
{
  "status": "VERIFIED"
}
```

### 5.1 Supported Statuses

- `PENDING`: Awaiting review.
- `VERIFIED`: Accepted during review.
- `DISPUTED`: Marked as disputed.
- `REJECTED`: Rejected during review.

Only records with the current status `PENDING` can be reviewed.

Successful reviews update the record status, reviewer identifier, and verification timestamp.

### 5.2 Verification Rules

The implementation enforces the following rules:

- Only ADMIN and VERIFIER roles may access the verification endpoints.
- Record identifiers must be valid positive integers.
- Review decisions must be VERIFIED, DISPUTED, or REJECTED.
- Nonexistent records return HTTP `404 Not Found`.
- Previously reviewed records cannot be reviewed again and return HTTP `409 Conflict`.
- Database transactions and pessimistic locking protect review operations from conflicting concurrent updates.

## 6. Audit Logging

The audit logging component records selected changes in the `audit_log` table.

Each audit entry can include:

| Field       | Description                             |
| ----------- | --------------------------------------- |
| user_id     | User performing the action              |
| entity_type | Type of affected entity                 |
| entity_id   | Identifier of affected record           |
| action      | Audit action                            |
| old_value   | Previous values stored as JSON          |
| new_value   | Updated values stored as JSON           |
| request_id  | Optional request correlation identifier |
| created_at  | Timestamp of the audit entry            |

### 6.1 Audited Operations

The current integration records:

- Village name verification decisions.
- Name origin verification decisions.
- User role changes.
- User account enable/disable changes.

Verification decisions use the `VERIFY` action except for rejected records, which use `REJECT`.

User role and account status changes use the `UPDATE` action.

### 6.2 Transactional Consistency

Audit entries are written using the same database transaction manager as the corresponding business operation.

If an audit insertion fails, the transaction fails, preventing the business operation from being committed without its audit entry.

This design supports traceability and consistency between the application data and its recorded changes.

## 7. Error Handling and Security

The implemented services use appropriate HTTP exceptions, including:

| HTTP Status      | Meaning                                                     |
| ---------------- | ----------------------------------------------------------- |
| 400 Bad Request  | Invalid identifiers, roles, statuses, or review decisions   |
| 401 Unauthorized | Invalid credentials or unauthenticated access               |
| 403 Forbidden    | Insufficient permissions or prohibited self-management      |
| 404 Not Found    | Requested user or verification record does not exist        |
| 409 Conflict     | Duplicate account information or previously reviewed record |

Security measures include password hashing, JWT validation, backend role enforcement, account status checks, restricted administrative operations, and transactional audit logging.

## 8. Automated Testing

Unit tests were implemented using Jest and NestJS Testing utilities.

| Component                         | Number of Tests |
| --------------------------------- | --------------: |
| AuthService                       |               6 |
| UsersService                      |               8 |
| VerificationService               |              10 |
| AuditService                      |               3 |
| **Individual Contribution Total** |          **27** |

The complete project unit test suite was executed successfully:

- **16 test suites passed**
- **65 tests passed**
- **0 failed tests**

### 8.1 Commands

Build the project:

```powershell
npm.cmd run build
```

Run all unit tests:

```powershell
npm.cmd test -- --runInBand
```

Run only the individual contribution tests:

```powershell
npm.cmd test -- --runInBand src/auth/auth.service.spec.ts src/users/users.service.spec.ts src/verification/verification.service.spec.ts src/audit/audit.service.spec.ts
```

Unit tests use mocks for repositories and transactions. Additional manual API and PostgreSQL checks were performed during development.

## 9. GitHub Contribution Evidence

**Repository:** https://github.com/shaima-taqatiq/Qaryati_Project

**Feature Branch:** `feature/diala-auth-users-verification`

Development was organized into separate commits for authentication, authorization, user management, verification, audit logging, and automated tests.

The automated testing contribution includes commit:

`1103dd8 — test: add unit tests for auth users verification and audit`

This branch preserves the individual implementation history for code review and integration with the team project.

## 10. Scope and Limitations

The verification implementation currently supports VillageName and NameOrigin records. Other data types require their own verification integration where applicable.

Audit logging is integrated with verification decisions and user role/status updates. The existence of additional audit action values does not imply that every application operation is already audited.

Unit tests validate service behavior using mocks; they do not replace database integration tests or end-to-end authorization tests.

## 11. Conclusion

My contribution provides the authentication, authorization, user administration, verification, and audit logging foundation for the Qaryati backend.

The implementation emphasizes security, role separation, data integrity, traceability, and automated testing. It is maintained in a dedicated feature branch to facilitate review and integration with the work of the other team members.

**Prepared by:** Diala Samer Mohammad Bakir  
**Role:** Person 2 — Backend Development
