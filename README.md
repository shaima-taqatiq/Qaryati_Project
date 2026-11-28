# Qaryati – Palestinian Villages Knowledge Platform

## Project Overview

Qaryati is a backend-focused knowledge platform for managing structured information about Palestinian villages, including village identity, administration, names, geography, population, history, heritage, economy, facilities, and data sources.

The platform provides structured REST APIs, database persistence, authentication, authorization, verification workflows, and Audit logging.

The repository also includes a partial React and TypeScript frontend developed by Diala Samer Bakeer to support and validate authentication, user administration, role-based access control, verification workflows, and Audit Log inspection through real backend API integration.

The frontend covers selected application functionalities and does not represent a complete user interface for all project modules.

## Technology Stack

### Backend

- Node.js
- NestJS
- TypeScript
- PostgreSQL
- TypeORM

### Partial Frontend

- React
- TypeScript
- Vite

### Security

- JWT Authentication
- Argon2id Password Hashing
- Role-Based Access Control (RBAC)
- PostgreSQL-backed Access Sessions
- HttpOnly Cookies
- CSRF Protection
- Audit Logging
- Login Rate Limiting

### Testing and Infrastructure

- Jest
- Supertest
- Playwright
- Postman
- Newman
- k6
- OpenAPI 3.0.3
- Swagger UI
- Docker
- Docker Compose

See the [technology choices and trade-offs](docs/authentication-architecture.md#technology-choices-and-trade-offs) for implementation-based reasoning, alternatives, and limitations.

## Project Setup

### 1. Clone the Repository

```bash
git clone https://github.com/shaima-taqatiq/Qaryati_Project.git
cd Qaryati_Project
```

### 2. Install Dependencies

Install backend dependencies:

```bash
npm ci
```

Install frontend dependencies:

```bash
npm ci --prefix frontend
```

### 3. Configure Environment Variables

Create a private `.env` file based on `.env.example`.

Example development configuration:

```env
DB_HOST=127.0.0.1
DB_PORT=5433
DB_USERNAME=qaryati
DB_PASSWORD=REPLACE_LOCALLY
DB_DATABASE=qaryati
JWT_SECRET=REPLACE_LOCALLY
DB_RUN_MIGRATIONS=false
```

These values are development examples only.

Verify the intended database before starting the application.

Startup migrations are disabled by default and require explicit `DB_RUN_MIGRATIONS=true` configuration.

Docker Compose explicitly enables migrations for its API service. Isolated validation runners explicitly enable migrations only for their independently provisioned temporary databases.

Never commit `.env`, database passwords, JWT signing secrets, or runtime authentication tokens.

### Local JWT Secret Generation

Create `.env` from `.env.example` only if `.env` does not already exist.

Preserve existing private configuration.

For a new configuration, the following PowerShell command replaces exactly one unchanged JWT placeholder with 48 cryptographically random bytes encoded as hexadecimal.

```powershell
@'
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const file = '.env';
const text = fs.readFileSync(file, 'utf8');
const entries = text.match(/^\s*(?:export\s+)?JWT_SECRET\s*=/gm) ?? [];
const placeholder = /^JWT_SECRET=REPLACE_LOCALLY(?=\r?$)/m;

if (entries.length !== 1 || !placeholder.test(text)) {
  throw new Error('Expected exactly one unchanged JWT placeholder; no changes made.');
}

fs.writeFileSync(file, text.replace(placeholder, () =>
  'JWT_SECRET=' + randomBytes(48).toString('hex')));
'@ | node
```

The command does not print the generated secret or contact a database.

It refuses to replace an existing key or a configuration containing duplicate JWT_SECRET entries.

Protect `.env` using local account permissions. Git ignore rules are not encryption.

Replacing an existing signing key invalidates tokens signed with that key.

Browser authentication remains disabled by default. See the [authentication architecture](docs/authentication-architecture.md#configuration-and-transport-boundary) for configuration requirements.

## First Administrator Provisioning

Normal database migrations create the required database schema and seed governorates but do not automatically create an administrator account.

The user-management API requires an authenticated, enabled ADMIN to create additional users.

A dedicated command-line provisioning mechanism is available to securely initialize the first administrator.

### Provisioning Command

Build the backend:

```bash
npm run build
```

After applying the approved migrations and independently verifying the intended database, execute:

```bash
npm run bootstrap:admin -- --approve-first-admin
```

Review the displayed database target.

Enter the following confirmation when prompted:

```text
CREATE FIRST ADMIN
```

Provide the administrator username, email, password, and password confirmation.

### Security Properties

The administrator provisioning mechanism provides:

- Explicit operator approval.
- Interactive terminal verification.
- Database configuration validation.
- Database identity verification.
- Hidden password input.
- Password confirmation.
- Argon2id password hashing.
- Transactional administrator creation.
- Duplicate administrator prevention.
- Concurrent bootstrap protection.
- Sanitized Audit record creation.
- Database connection cleanup.
- Safe error handling without credential disclosure.

The CLI reuses the existing transactional administrator bootstrap service.

An existing disabled ADMIN does not permit duplicate bootstrap or bypass the established administrator recovery restrictions.

No default administrator credentials or public bootstrap endpoint are provided.

The provisioning command does not automatically run migrations or synchronize the database schema.

Only authorized operators may execute this command against an explicitly approved database.

### Isolated Local Administrator Provisioning

The independently verified local runtime also supports:

```bash
npm run local:bootstrap-admin -- --approve-first-admin
```

See:

- [Local runtime configuration and safety](docs/local-runtime.md)
- [Local startup and recovery](docs/LOCAL-HANDOVER.md)
- [Project integration and testing improvements](docs/team-integration-completion.md)

### Disposable Test Administrator

The Postman regression runner provisions a disposable administrator inside its own independently verified temporary PostgreSQL cluster.

The runner requires explicit `--allow-test-writes` approval and removes its owned temporary resources after execution.

This test fixture mechanism must not be used to initialize an existing or shared database.

See [Postman test safety](docs/postman-test-safety.md).

## Running the Application

### Option A: Existing Isolated Local Runtime

The existing local runtime provides an independently owned PostgreSQL environment and the integrated authentication and administration workspace.

From the repository root:

```bash
npm run local:preflight:source
npm run local:start
```

Open:

```text
https://localhost:52517/
```

Do not reinitialize an existing installation or use the original database for validation.

See:

- [Local startup and recovery](docs/LOCAL-HANDOVER.md)
- [Local runtime documentation](docs/local-runtime.md)
- [Integration evidence](docs/final-integration-evidence.md)
- [Verification demonstration](docs/verification-demonstration.md)

### Option B: Backend Development

After configuring the intended database and applying approved migrations:

```bash
npm run start:dev
```

The API uses the configured application port.

The default development API address is:

```text
http://localhost:3000
```

### Option C: Production Build

Build the backend:

```bash
npm run build
```

Start the compiled backend using the approved environment configuration:

```bash
npm run start:prod
```

Build the partial frontend:

```bash
npm run build --prefix frontend
```

Production deployment requires environment-specific database configuration, HTTPS, trusted proxy settings, secret management, and security review.

Successful local production builds do not constitute production deployment certification.

## Docker Compose

Docker Compose provides configuration for running the PostgreSQL database and NestJS API.

Before starting, create the local environment file only if it does not already exist.

On Windows PowerShell:

```powershell
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}
```

On Linux/macOS:

```bash
cp -n .env.example .env
```

Configure private values, particularly:

- DB_PASSWORD
- JWT_SECRET

The JWT signing secret must satisfy the application configuration requirements.

Do not overwrite existing private configuration.

### Existing Installations: Old Containers Are Not Reused

The Compose project name is fixed as `qaryati` (top-level `name:` in `docker-compose.yml`). Earlier setups ran under the folder-derived project name `qaryati_project`, for example a container named `qaryati-postgres`.

The current stack does **not** reuse that container or its volume. It starts with its own empty volume (`qaryati_qaryati_postgres_data`), applies the migrations, and needs a new first administrator. It also leaves the old container untouched. The old container may publish host port 5433 on all interfaces, so do not run it at the same time as the new stack.

To keep the old data, dump it **before** starting the new stack. Use the `DB_USERNAME` and `DB_DATABASE` values that the old container was created with:

```bash
docker ps -a --filter label=com.docker.compose.project=qaryati_project
docker start qaryati-postgres
docker exec qaryati-postgres pg_dump -U <old-user> -d <old-database> --format=custom --file=/tmp/qaryati-old.dump
docker cp qaryati-postgres:/tmp/qaryati-old.dump ./qaryati-old.dump
docker stop qaryati-postgres
```

The dump is written inside the container and copied out with `docker cp`. Redirecting `pg_dump` output with `>` in Windows PowerShell 5.1 corrupts binary dumps. In Git Bash on Windows, prefix these commands with `MSYS_NO_PATHCONV=1` so container paths such as `/tmp/...` are not rewritten into Windows paths.

Then start the new stack, restore the dump, and restart the API so any newer migrations run against the restored data:

```bash
docker compose up --build -d
docker compose cp ./qaryati-old.dump postgres:/tmp/qaryati-old.dump
docker compose exec postgres pg_restore -U qaryati -d qaryati --clean --if-exists --no-owner /tmp/qaryati-old.dump
docker compose restart api
```

Keep `qaryati-old.dump` private: it contains account data and password hashes. Remove the old container and volume only after the restored data has been checked.

### Build and Start

```bash
docker compose up --build -d
```

### Check Service Status

```bash
docker compose ps
```

### View API Logs

```bash
docker compose logs -f api
```

### Expected Service Addresses

- API: http://localhost:3000
- Swagger UI: http://localhost:3000/api/docs
- OpenAPI JSON: http://localhost:3000/api/docs/openapi.json

PostgreSQL is exposed on host port 5433 by default.

The API communicates with PostgreSQL through the internal Docker Compose service.

The current Compose configuration binds published services to loopback by default.

### First Administrator in Docker

After verifying the intended container environment, database identity, and successful migration execution, the administrator CLI can be invoked using:

```bash
docker compose exec api npm run bootstrap:admin -- --approve-first-admin
```

Validated on November 28, 2026. The command needs an interactive terminal. It stops without creating an account when the approval flag or a terminal is missing, the confirmation phrase is wrong, the passwords differ, or an ADMIN already exists.

### Stop Services

```bash
docker compose down
```

Restart the existing services:

```bash
docker compose up -d
```

PostgreSQL data is stored in a persistent Docker volume.

Do not execute `docker compose down -v` unless permanent deletion of the database volume is explicitly intended and authorized.

### Docker Validation Status

Validated on November 28, 2026 (Docker 29.9.2, Compose v5.6.1) in a throwaway Compose project started from an empty volume and deleted afterwards:

- Clean `up --build`: all 8 migrations applied, 19 tables, 16 governorates, no accounts.
- First administrator created with the command above; invalid attempts were refused.
- Login 200, Swagger UI and its local assets 200, OpenAPI JSON 200 (84 operations).
- 69/69 API checks across every module (CRUD, RBAC 401/403, 400/404/409 error format, verification, audit viewer, logout, login rate limit 429).
- `docker compose down` (without `-v`) and `up`: migrations not re-applied; accounts, village data, population and audit rows kept; login still worked.
- After the Batch 1 fixes, a second clean startup passed 31/31 checks: one write per module, security headers, village CREATE/UPDATE audit rows with the acting user, the reviewer-independence 422, and per-account login budgets.
- The API container runs as the non-root `node` user, and published ports are bound to 127.0.0.1.

## Project Architecture

The backend follows a modular NestJS architecture.

Application domains are organized into controllers, services, DTOs, database entities, and supporting modules.

The architecture uses:

- Dependency injection.
- Separation of concerns.
- Typed request and response contracts.
- Database integrity constraints.
- Transactional operations.
- Authentication and authorization guards.
- Centralized exception handling.
- Structured logging.
- Audit recording.

### Main Application Domains

- Authentication
- Users and administration
- Access sessions
- Audit
- Villages
- Governorates
- Local authorities
- Village names
- Name origins
- Geography
- Population
- Historical events
- Cultural elements
- Economic activities
- Facilities
- Landmarks
- Sources
- Geocoding

### Repository Structure

```text
Qaryati_Project/
├── src/
├── frontend/
├── test/
├── tests/
├── scripts/
├── docs/
├── package.json
├── Dockerfile
└── README.md
```

The `frontend/` directory contains the partial React and TypeScript implementation for selected authentication, administration, verification, and Audit workflows.

## Database Documentation

The database uses PostgreSQL and TypeORM.

See the [Entity Relationship Diagram](docs/erd.md) for the approved entities, attributes, and relationships.

Database schema changes must be coordinated through approved migrations.

Automatic schema synchronization must not be used as a substitute for controlled migrations.

## API Versioning

Versioned REST endpoints use the following convention:

```text
/api/v1/...
```

The team API contract also includes existing unprefixed routes, including applicable root, governorate, and local-authority endpoints.

## API Documentation

### Complete Team API Reference

- [Team API reference](docs/api-reference.md)
- [Complete OpenAPI specification](docs/qaryati.openapi.json)

### Module Specifications

- [Application API](docs/application.openapi.json)
- [Authentication, Users and Verification API](docs/authentication-users-verification.openapi.json)
- [Villages API](docs/villages.openapi.json)
- [Geography API](docs/geography.openapi.json)
- [Population API](docs/population.openapi.json)
- [History API](docs/history.openapi.json)
- [Cultural Elements API](docs/cultural-elements.openapi.json)
- [Economic Activities API](docs/economic-activities.openapi.json)
- [Facilities API](docs/facilities.openapi.json)
- [Landmarks API](docs/landmarks.openapi.json)
- [Sources API](docs/sources.openapi.json)
- [Geocoding API](docs/geocoding.openapi.json)

### Additional API References

- [Authentication, Users and Verification API reference](docs/authentication-users-verification-api.md)
- [Landmark API reference](docs/landmarks-api.md)
- [Audit Log Viewer](docs/audit-log-viewer.md)
- [API error model](docs/error-model.md)

Examples contain synthetic placeholders only.

Never publish real credentials, live JWTs, signing secrets, or populated Postman environments.

## Interactive Swagger UI

Run the backend using an approved private configuration:

```bash
npm run start:dev
```

Open:

```text
http://localhost:3000/api/docs
```

Download the OpenAPI contract from:

```text
http://localhost:3000/api/docs/openapi.json
```

The Swagger UI serves the checked-in team OpenAPI contract.

All UI assets are served locally.

The documentation is public and read-only. Actual API operations retain their existing authentication and authorization requirements.

### Generate and Verify the Team Contract

After modifying the relevant module specification:

```bash
node scripts/build-team-openapi.cjs
node scripts/build-team-openapi.cjs --check
node scripts/check-team-openapi-coverage.cjs
node --test scripts/team-openapi.test.cjs
npm test -- --runInBand --runTestsByPath src/documentation/swagger-ui.spec.ts
```

The builder checks component compatibility, operation IDs, and local references.

The coverage checker compares documented HTTP methods and paths against registered NestJS controllers.

The November 28, 2026 validation matched all 84 registered team API operations with the documented contract.

No missing or extra operations were reported.

This confirms route documentation consistency, not complete runtime coverage of every operation.

### Swagger Architecture and Security

Swagger is presentation middleware mounted at the absolute `/api/docs` path.

Both the UI and JSON download use the same checked-in OpenAPI contract.

A relative server origin preserves the current backend port and existing API paths.

Palestinian-inspired branding is isolated in `src/documentation/swagger-theme.css`, copied to the build through Nest assets.

The native Swagger mount, hash routing, method colors, and response colors are preserved.

The server-rendered semantic shell provides navigation derived from the contract tags.

No additional UI framework or client-side DOM rewriting is used.

All fonts use the local system stack, and Swagger assets are served locally.

A low-opacity, locally embedded SVG fishnet-and-knot motif decorates the sidebar without scripts, remote images, or animation.

Role restrictions are documented through operation descriptions and role extensions.

NestJS guards enforce access at runtime.

JWT authorization is not persisted across refreshes.

The remote specification validator is disabled.

Deployment packages must retain the OpenAPI contract and compiled Swagger assets.

### Try JWT Authentication

1. Expand `POST /api/v1/auth/login`.
2. Select **Try it out**.
3. Enter credentials for an authorized local test account.
4. Execute the request.
5. Copy only the returned `access_token`.
6. Select **Authorize**.
7. Paste the token into `bearerAuth` without the `Bearer ` prefix.
8. Try `GET /api/v1/users` with an enabled ADMIN account.
9. Remove authorization after completing the demonstration.

Expected responses:

- Authenticated ADMIN: HTTP 200.
- Unauthenticated request: HTTP 401.
- Authenticated non-ADMIN: HTTP 403.

Swagger sends real API requests.

Use read-only operations for shared-database demonstrations.

Write demonstrations require an independently provisioned disposable backend and database.

A different application port alone does not establish database isolation.

See the [safe Swagger discussion demonstration](docs/swagger-discussion-demo.md).

### Historical Swagger Validation

The November 19, 2026 Swagger validation passed:

- 161 Jest tests across 19 suites.
- Seven documentation integration tests.
- Backend production build.
- Desktop, tablet, and mobile browser checks.
- Authenticated HTTP 200 and unauthenticated HTTP 401 demonstrations.
- 76 Postman requests and 248 assertions.
- Validation of 66 actual responses across eight documented operations.

These are historical results and must not be added to the current regression totals.

The validation does not represent a complete accessibility audit or production deployment certification.

## Authentication and Authorization

The authentication implementation supports Bearer JWT authentication and an optional secure browser authentication flow.

The security architecture includes:

- Argon2id password hashing.
- JWT signature and expiration validation.
- Role-Based Access Control.
- PostgreSQL-backed access sessions.
- Account status enforcement.
- Session revocation.
- Audit logging.
- Login rate limiting.

See:

- [Authentication architecture](docs/authentication-architecture.md)
- [Authentication, authorization and verification implementation](docs/authentication-authorization-verification.md)
- [Security threat model](docs/security-threat-model.md)
- [Access session management](docs/access-session-management.md)
- [JWT temporal validation](docs/jwt-temporal-validation.md)
- [Operational logging](docs/operational-logging.md)

## Browser Authentication

Browser authentication is disabled by default.

The optional HTTPS browser authentication flow uses:

- HttpOnly cookies.
- Exact trusted Origins.
- Signed session-bound CSRF protection.
- PostgreSQL-backed session validation.

The browser authentication flow does not return its JWT in JSON.

The existing Bearer authentication API retains its response contract.

Browser logout revokes the current registered session before clearing cookies.

Bearer logout revokes its current session.

Logout-all revokes all sessions belonging to the authenticated user.

Account deactivation revokes sessions atomically with the account status change and Audit recording.

Account reactivation does not restore previously revoked sessions.

Requests already authorized may finish. Later requests using revoked JWTs are rejected.

There is no refresh token.

### Partial Frontend Integration

The partial React frontend was developed by Diala Samer Bakeer and integrates with real backend APIs.

Its supported workflows include:

- Login and logout.
- Browser session management.
- User administration.
- Role-based access behavior.
- Account status management.
- Village name verification.
- Name origin verification.
- Audit Log inspection.

The frontend is not a complete interface for every project module.

See [frontend integration documentation](frontend/INTEGRATION.md).

### Browser Authentication Documentation

- [Authentication architecture and configuration](docs/authentication-architecture.md)
- [Authentication API reference](docs/authentication-users-verification-api.md)
- [Browser security evidence](docs/browser-auth-security-evidence.md)
- [ADR 004: Dual authentication transports](docs/adr/004-dual-authentication-transports.md)
- [ADR 005: Cookies, CSRF and Origin](docs/adr/005-browser-cookie-csrf-origin.md)
- [ADR 006: Original session lifecycle](docs/adr/006-browser-session-lifecycle.md)
- [Current access session management](docs/access-session-management.md)

ADR 006 describes an earlier session lifecycle design. The current replacement is documented in Access Session Management.

Read the configuration and isolation requirements before enabling browser authentication.

Production HTTPS certificates and proxy configuration require separate deployment review.

## Login Rate Limiting

Bearer and browser login share two default budgets per backend process:

```text
5 requests per 60000 milliseconds per client IP and email
20 requests per 60000 milliseconds per client IP, across all emails
```

The email is normalized (trimmed, lower-case) before keying, so one account locked out by failed attempts does not block other accounts logging in from the same machine, while the per-IP cap still stops one client from guessing across many accounts.

Requests exceeding either budget receive:

```text
429 TOO_MANY_REQUESTS
```

The response includes a Retry-After header.

Configuration variables:

```env
LOGIN_RATE_LIMIT=5
LOGIN_RATE_LIMIT_PER_IP=20
LOGIN_RATE_LIMIT_WINDOW_MS=60000
```

`LOGIN_RATE_LIMIT_PER_IP` defaults to four times `LOGIN_RATE_LIMIT` and must not be lower than it. Values above the defaults (more than 5 per account, more than 20 per IP, or a window under 60000 ms) are accepted only by the explicit isolated-test profile.

Invalid configuration values fail application startup.

JWT-protected reads are not affected by login quota exhaustion.

The current limiter uses process-local memory.

Distributed rate limiting across multiple backend instances remains a separate deployment requirement.

Trusted proxy configuration must be reviewed for the intended deployment environment.

## Audit Logging

Audit logging records applicable administrative and verification operations.

The ADMIN-only Audit Log Viewer provides read-only access through:

```text
GET /api/v1/audit-logs
```

The API supports documented filtering, pagination, and exact string BIGINT identifiers.

The latest Postman regression update validates additional VillageName and NameOrigin creation Audit records introduced by the backend security-hardening changes.

Audit validation includes:

- Actor identity.
- Entity identity.
- Action type.
- Request correlation.
- Expected payload fields.
- Old and new values.
- Database persistence.
- Sensitive-data exclusion.
- Exact expected Audit record count.

Passwords, runtime JWTs, and signing secrets must not be included in Audit payloads.

See [Audit Log Viewer documentation](docs/audit-log-viewer.md).

## Testing and Quality Assurance

The project uses automated unit testing, controller contract testing, service testing, API regression, browser integration, database integration, security validation, and performance testing.

### Backend Build

```bash
npm run build
```

### Frontend Build

```bash
npm run build --prefix frontend
```

### Automated Tests

```bash
npm run test -- --runInBand
```

### Test Coverage

```bash
npm run test:cov -- --runInBand
```

### Local Safety Tests

```bash
npm run test:local-safety
```

### Isolated PostgreSQL Rollback Tests

```bash
npm run test:rollback
```

The rollback runner provisions and verifies its own loopback-only PostgreSQL cluster.

PostgreSQL tools must already be installed.

See [backend security validation](docs/backend-security-validation.md) and [testing reproducibility](docs/testing-reproducibility.md).

### Legacy End-to-End Tests

The existing `test:e2e` command is not approved for execution until database isolation and current authentication expectations are established.

Some legacy tests import AppModule and may load local database configuration.

A historical test flag is not proof of database isolation.

Do not execute legacy end-to-end tests against the shared database.

The default database-free Jest regression suite is separate from these legacy integration tests.

## Automated Postman Regression

Run the existing Postman collection against an independently verified disposable PostgreSQL cluster:

```bash
npm run test:postman -- --allow-test-writes
```

The runner:

- Builds the application.
- Provisions and verifies a temporary database.
- Explicitly enables migrations for the temporary backend.
- Creates disposable test accounts.
- Executes the existing Postman collection.
- Preserves the default login rate limit.
- Validates correlated Audit records.
- Verifies database persistence.
- Removes its owned temporary resources.

No shared database is used.

The latest execution passed:

- 132/132 Newman requests.
- 855/855 Newman assertions.
- 228 additional Audit assertions.
- 22 expected correlated Audit records.

The runner was updated to recognize additional VillageName and NameOrigin creation Audit records without weakening the existing assertions.

Generated reports are stored locally under:

```text
.tmp/validation/postman-<UUID>/newman-results.json
```

The runner prints the exact output location.

See [Postman setup, execution and safety](docs/postman-test-safety.md) for prerequisites, temporary UI mode, pacing, and cleanup.

Generated reports remain local artifacts unless separately reviewed for publication.

## Frontend Integration Validation

The frontend integration runner uses the actual React frontend, NestJS backend, PostgreSQL database, and Chrome browser.

Run after reviewing the documented prerequisites:

```bash
node frontend/scripts/run-integration.cjs --allow-test-writes
```

The November 28, 2026 execution passed:

- 18/18 frontend integration workflows.
- 1/1 frontend restart integration test.
- 68/68 Chrome security checks in the separate browser security runner.
- Backend production build.
- Frontend production build.
- Temporary resource cleanup.

The executed workflows validate the supported authentication, administration, verification, and Audit functionality.

Complete frontend coverage across every team module is not claimed.

## Database Migration Compatibility

Following the backend security-hardening changes, startup migrations became disabled by default.

Existing isolated validation runners required explicit migration activation to initialize their temporary databases.

The following runners were updated:

- `frontend/scripts/run-integration.cjs`
- `frontend/scripts/run-p3-isolated.cjs`
- `frontend/scripts/run-team-write-isolated.cjs`
- `scripts/run-auth-performance.cjs`
- `scripts/run-chrome-security.cjs`
- `scripts/run-postman-regression.cjs`

Each runner explicitly sets:

```env
DB_RUN_MIGRATIONS=true
```

This configuration is restricted to the independently provisioned temporary validation environments.

The global application migration policy remains unchanged.

The correction restores test infrastructure compatibility without enabling automatic migrations globally.

## Performance Testing

The project includes isolated performance validation using k6.

The performance infrastructure covers selected authenticated read operations, team write workflows, and authentication operations.

The November 28, 2026 execution successfully validated:

- Isolated read performance runner.
- Isolated team write performance runner.
- Authentication performance runner.
- Temporary resource cleanup.

These results confirm successful execution within the configured workloads.

They do not establish unlimited scalability, sustained production capacity, or complete team-wide load coverage.

See:

- [Team performance report](docs/team-performance-report.md)
- [Authentication performance](docs/authentication-performance.md)
- [Performance baseline](docs/performance-baseline.md)
- [Performance P3](docs/performance-p3.md)
- [Individual performance validation](docs/individual-performance-validation.md)
- [Authenticated k6 validation](docs/k6-authenticated-validation.md)

Historical performance measurements retain their original execution dates, workload definitions, and limitations.

## Local Runtime and Recovery Validation

The independently owned local runtime supports:

- Verified source backup.
- Controlled PostgreSQL initialization.
- Database identity verification.
- Restricted runtime permissions.
- Approved migration execution.
- Secure first administrator provisioning.
- Local HTTPS authentication.
- Application restart persistence.
- Database backup and recovery.

Run the local runtime integration validation using a verified recovery manifest:

```bash
node scripts/test-local-runtime.cjs --allow-test-writes --backup-manifest "<verified-manifest-path>"
```

The November 28, 2026 execution passed all 16 integration checks.

Validated behavior includes:

- Cleanup after initialization failure.
- Verified recovery backup and cluster initialization.
- Duplicate initialization prevention.
- Database identity and ownership verification.
- Eight trusted migrations applied.
- No automatic account, village, or source creation.
- Restricted database permissions.
- Invalid administrator input rejection.
- Audit failure transaction rollback.
- Concurrent first administrator protection.
- Exact BIGINT identity and Argon2id verification.
- Disabled administrator bypass prevention.
- Real Chrome HTTPS authentication.
- Application and PostgreSQL restart persistence.
- Database backup integrity verification.
- Restoration into a separate recovery database.

Owned application services and PostgreSQL processes were stopped successfully after validation.

See:

- [Local runtime documentation](docs/local-runtime.md)
- [Local startup and recovery](docs/LOCAL-HANDOVER.md)

## Latest Project Integration and Validation

**Validation date: November 28, 2026**

The latest integration update addresses outstanding administrator provisioning, frontend integration, database migration compatibility, automated API testing, and Audit regression requirements.

### Implemented Improvements

- Secure first administrator provisioning CLI.
- Shared interactive administrator credential input.
- Explicit migration configuration for six isolated validation runners.
- Expanded administrative and cross-module API contract testing.
- Expanded village and village name service testing.
- Extended authentication access-session testing.
- Administrator provisioning regression tests.
- Updated Postman Audit verification.
- Updated project documentation and team handover.

### Automated Test Expansion

Seven additional test suites introduce 163 automated tests.

| Test Area                       | Added Tests |
| ------------------------------- | ----------: |
| Administrative API contracts    |          13 |
| Cross-module API contracts      |          51 |
| Access session security         |          16 |
| Initial administrator bootstrap |          14 |
| Village services                |          23 |
| Village name services           |          25 |
| Administrator CLI               |          21 |
| Total                           |         163 |

### Test Coverage Improvement

| Metric             | Previous | Current | Improvement |
| ------------------ | -------: | ------: | ----------: |
| Passing tests      |    1,875 |   2,584 |        +709 |
| Statement coverage |   85.09% |  89.57% |    +4.48 pp |
| Branch coverage    |   79.73% |  83.54% |    +3.81 pp |
| Function coverage  |   78.53% |  86.36% |    +7.83 pp |
| Line coverage      |   85.13% |  90.02% |    +4.89 pp |

All 22 API controllers achieved 100% function and line coverage in the executed Jest coverage report.

Controller coverage does not independently establish complete end-to-end validation, authorization coverage, or database integration for every API operation.

### Final Local Validation Results

| Validation                               | Result           |
| ---------------------------------------- | ---------------- |
| Backend production build                 | PASS             |
| Frontend TypeScript and production build | PASS             |
| Jest automated tests                     | 2,584/2,584 PASS |
| Jest test suites                         | 92/92 PASS       |
| Failed Jest tests                        | 0                |
| Administrator CLI tests                  | 21/21 PASS       |
| Bootstrap service tests                  | 14/14 PASS       |
| Local safety tests                       | 21/21 PASS       |
| Frontend integration workflows           | 18/18 PASS       |
| Frontend restart integration             | 1/1 PASS         |
| Chrome security checks                   | 68/68 PASS       |
| Newman requests                          | 132/132 PASS     |
| Newman assertions                        | 855/855 PASS     |
| Additional Audit assertions              | 228 PASS         |
| Correlated Audit records                 | 22 verified      |
| Local runtime integration checks         | 16/16 PASS       |
| Scoped OpenAPI operations                | 16 validated     |
| Team OpenAPI operation matching          | 84/84            |
| Isolated read performance validation     | PASS             |
| Isolated team write validation           | PASS             |
| Authentication performance validation    | PASS             |

The validation results represent separate test executions and must not be added together as a single automated test total.

No shared database was used for integration validation writes.

### Integration Documentation

- [Project Integration, Security and Testing Improvements](docs/team-integration-completion.md)
- [Team Integration Handover](docs/team-handover.md)
- [Frontend Integration](frontend/INTEGRATION.md)
- [Final Integration Evidence](docs/final-integration-evidence.md)
- [Final Integration Delivery](docs/final-integration-delivery.md)

The detailed integration report documents the implemented changes, modified files, validation results, reproduction commands, and engineering limitations.

The handover document identifies completed requirements and the remaining work needed for final team integration.

## Historical Validation Evidence

Earlier security, integration, performance, and database reports remain available as dated historical snapshots.

They retain their original results and execution conditions.

### Backend Security Evidence

- [Backend validation index](docs/backend-validation-index.md)
- [Backend security validation](docs/backend-security-validation.md)
- [Advanced authentication security validation](docs/advanced-auth-security-validation.md)
- [Browser authentication security evidence](docs/browser-auth-security-evidence.md)
- [Final security validation](docs/final-security-validation.md)

Earlier security validation included:

- 218 Jest tests across 21 suites and eight PostgreSQL tests.
- 464 Jest tests, 50 PostgreSQL tests, 109 Newman requests, 702 assertions, 117 additional Audit checks, and 61 Chrome/HTTPS checks.
- The November 21 Audit Request ID index regression with 836 Jest tests and 175 isolated PostgreSQL tests.

These figures represent separate historical executions.

The latest Jest regression total, after the November 28, 2026 Batch 1 review fixes, is 2,628 passing tests across 93 suites (coverage run: 89.62% statements, 83.60% branches, 86.52% functions, 90.07% lines).

The historical 175-test PostgreSQL rollback result is not presented as a newly executed November 28 result.

### Database and Audit Engineering

- [Authentication database profiling](docs/auth-database-profiling.md)
- [Audit Request ID index experiment](docs/audit-request-id-index-experiment.md)
- [Verification data integrity](docs/verification-data-integrity.md)
- [Access session management](docs/access-session-management.md)

Database migration deployment and any required legacy-token cutover must be coordinated before modifying an existing shared or production database.

## Remaining Project Integration Requirements

The latest update completes the secure first administrator provisioning implementation, scoped frontend integration validation, and automated API test coverage expansion.

The following requirements remain subject to further team coordination:

| Requirement                   | Current Status                                            |
| ----------------------------- | --------------------------------------------------------- |
| Docker integration            | Validated November 28, 2026 (see Docker Validation Status) |
| Additional frontend workflows | Requires module-specific review                           |
| Additional API scenarios      | Requires remaining end-to-end and business-service review |
| Distributed rate limiting     | Not implemented in the current update                     |
| Production deployment         | Pending deployment configuration and validation           |
| Dependency security findings  | Require coordinated review                                |
| Final CI integration          | Deferred until remaining team changes are complete        |
| Final project regression      | Required after final team integration                     |

Docker Compose was validated on November 28, 2026; see Docker Validation Status.

The current login rate limiter remains process-local.

Dependency security findings identified during package auditing require review before release.

The existing frontend remains a partial implementation rather than a complete interface for all application modules.

See the [Team Integration Handover](docs/team-handover.md) for continuation instructions.

## Team Development Workflow

The project uses Git and GitHub for collaborative development.

The standard workflow is:

1. Synchronize with the latest shared main branch.
2. Create or switch to the assigned development branch.
3. Implement the required changes.
4. Execute relevant tests.
5. Review the modified files.
6. Commit the changes.
7. Push the branch.
8. Open a Pull Request.
9. Complete team review.
10. Integrate the approved changes into main.

Coordinated integration updates must preserve existing team changes and avoid overwriting other contributors' work.

Before continuing development, synchronize with the shared main branch:

```bash
git checkout main
git pull --ff-only origin main
npm ci
npm ci --prefix frontend
```

Preserve uncommitted local changes before switching branches or pulling.

Validate the updated baseline:

```bash
npm run build
npm run build --prefix frontend
npm run test:cov -- --runInBand
```

Never commit:

- Private `.env` files.
- Database credentials.
- JWT signing secrets.
- Runtime authentication tokens.
- Populated Postman environments.
- Temporary validation databases.
- Local tool configuration.
- Unreviewed generated reports.

Final CI integration and release validation should take place after the remaining team requirements are integrated.

## Engineering Documentation

Additional engineering documentation includes:

- [Architecture decisions](docs/decisions.md)
- [Future refactoring](docs/future-refactoring.md)
- [Backend delivery manifest](docs/backend-delivery-manifest.md)
- [Backend contribution documentation](docs/diala-backend-contribution.md)
- [Source comment inventory](docs/diala-source-comment-inventory.md)
- [Testing reproducibility](docs/testing-reproducibility.md)
- [Project integration improvements](docs/team-integration-completion.md)
- [Team handover](docs/team-handover.md)

## License

This project is developed as a university software engineering project.

## Latest Project-Wide Integration and Validation

**Validation date:** November 28, 2026

**Contributor:** Diala Samer Bakeer

### Completed Integration Improvements

- Secure first administrator provisioning.
- Interactive administrator CLI with hidden password input.
- Argon2id password hashing and transactional Audit recording.
- Concurrent and duplicate administrator provisioning protection.
- Frontend and backend integration compatibility.
- Explicit migration configuration for six isolated validation runners.
- Expanded API and business-service test coverage.
- Project-wide JWT authentication and RBAC testing.
- Improved HTTP request and DTO validation.
- Safe route identifiers and numeric conversion.
- Improved pagination and offset validation.
- PostgreSQL BIGINT range validation.
- Corrected VillageName and NameOrigin query filters.
- Expanded Governorate and LocalAuthority service coverage.
- Updated Postman and Audit regression validation.

### Project Scope

Qaryati is a backend-focused Palestinian villages knowledge platform implemented using NestJS, TypeScript, PostgreSQL and TypeORM.

The React and TypeScript frontend implemented by Diala Samer Bakeer is located in `frontend/` and covers authentication, user administration, verification and Audit workflows.

Backend validation, authorization and testing improvements extend across project modules.

### Final Automated Testing Results

| Validation                                |           Result |
| ----------------------------------------- | ---------------: |
| Jest tests                                | 2,584/2,584 PASS |
| Jest suites                               |       92/92 PASS |
| Failed tests                              |                0 |
| Additional automated tests                |              709 |
| Statement coverage                        |           89.57% |
| Branch coverage                           |           83.54% |
| Function coverage                         |           86.36% |
| Line coverage                             |           90.02% |
| Project-wide RBAC tests                   |     385/385 PASS |
| HTTP validation tests                     |       75/75 PASS |
| Administrative DTO tests                  |       39/39 PASS |
| Frontend integration workflows            |       18/18 PASS |
| Frontend restart integration              |         1/1 PASS |
| Chrome security checks                    |       68/68 PASS |
| Newman requests                           |     132/132 PASS |
| Newman assertions                         |     855/855 PASS |
| Additional Audit assertions               |         228 PASS |
| Correlated Audit records                  |      22 verified |
| Local runtime integration checks          |       16/16 PASS |
| Scoped OpenAPI operations                 |     16 validated |
| Team OpenAPI operation matching           |            84/84 |
| Backend production build                  |             PASS |
| Frontend production build                 |             PASS |
| Isolated performance runner compatibility |             PASS |

### Coverage Improvement

| Metric             | Initial Baseline | First Phase | Final Result |
| ------------------ | ---------------: | ----------: | -----------: |
| Automated tests    |            1,875 |       2,038 |        2,584 |
| Statement coverage |           85.09% |      88.68% |       89.57% |
| Branch coverage    |           79.73% |      82.98% |       83.54% |
| Function coverage  |           78.53% |      85.49% |       86.36% |
| Line coverage      |           85.13% |      89.06% |       90.02% |

A total of 709 additional automated tests were introduced: 163 in the first implementation phase and 546 in the second.

All 22 API controllers achieved 100% function and line coverage in the final reported Jest execution.

### First Administrator Setup

For a new approved installation, build the backend and apply the required migrations against the independently verified target database.

```bash
npm run build
npm run bootstrap:admin -- --approve-first-admin
```

Review the displayed database configuration and enter:

```text
CREATE FIRST ADMIN
```

Provide the administrator credentials interactively.

No default administrator credentials or public bootstrap endpoint are provided.

For the independently verified local runtime:

```bash
npm run local:bootstrap-admin -- --approve-first-admin
```

Do not provision an administrator against an existing or shared database without explicit authorization.

### Database Migration Policy

Automatic startup migrations remain disabled by default.

The six isolated validation runners explicitly enable migrations for their independently provisioned temporary databases.

The global application migration policy remains unchanged.

The existing PostgreSQL database architecture is preserved.

### Reproduction Commands

```bash
npm run build
npm run build --prefix frontend
npm test -- --runInBand --coverage
npm run test:local-safety
npm run validate:openapi
node scripts/check-team-openapi-coverage.cjs
```

After reviewing the documented prerequisites and approving disposable test writes:

```bash
node frontend/scripts/run-integration.cjs --allow-test-writes
node scripts/run-postman-regression.cjs --allow-test-writes
node scripts/run-chrome-security.cjs --allow-test-writes
```

For local runtime integration, a verified recovery manifest is required:

```bash
node scripts/test-local-runtime.cjs --allow-test-writes --backup-manifest "<verified-manifest-path>"
```

### Integration Documentation

- [Project Integration, Security and Testing Improvements](docs/team-integration-completion.md)
- [Team Integration Handover](docs/team-handover.md)
- [Team Performance Report](docs/team-performance-report.md)
- [Frontend Integration](frontend/INTEGRATION.md)

### Database Safety

Real PostgreSQL databases were used for isolated integration, transaction, persistence, recovery and performance validation.

No shared project database was used for integration validation writes.

Mocked dependencies were used for isolated unit, controller and authorization tests.

Generated execution reports remain local under `.tmp/validation/` unless separately reviewed and approved for publication.

### Remaining Team Requirements

- Additional module-specific frontend workflows if required.
- Additional API end-to-end scenarios where required.
- Distributed rate limiting.
- Dependency security review.
- Production deployment.
- Final CI integration.
- Final regression against the completed shared project version.

Docker Compose startup, migrations, first administrator provisioning, login, Swagger and restart persistence were validated on November 28, 2026.

The current login rate limiter remains process-local.

The reported results establish successful local validation within the documented scope, not complete production deployment certification.

Final CI integration is deferred until the remaining team changes are completed.
