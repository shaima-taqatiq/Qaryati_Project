# Qaryati – Palestinian Villages Knowledge Platform

## Integrated authentication and administration workspace

The approved frontend uses real APIs, secure browser sessions and PostgreSQL-backed roles. Start the existing local installation from the repository root with `npm.cmd run local:preflight:source` then `npm.cmd run local:start`; open `https://localhost:52517/`. Do not reinitialize an existing installation or use the original database for validation.

See [startup and recovery](docs/LOCAL-HANDOVER.md), [current executed evidence](docs/final-integration-evidence.md), [isolated VERIFIER discussion](docs/verification-demonstration.md), [endpoint coverage](frontend/INTEGRATION.md) and [team integration/delivery](docs/final-integration-delivery.md). Earlier test tables remain dated historical snapshots. Public deployment, Docker, team-wide load coverage and shared migration review remain separate integration conditions.

Qaryati is a backend API for managing structured information about Palestinian villages, including village identity, administration, names, geography, population, history, heritage, economy, facilities, and data sources.

## Technology Stack

- NestJS
- TypeScript
- PostgreSQL
- TypeORM
- Docker

The existing stack supports the scoped authentication, authorization, users, verification and audit backend through NestJS dependency injection, TypeScript contracts, TypeORM transactions and PostgreSQL integrity constraints. See the [technology choices and trade-offs](docs/authentication-architecture.md#technology-choices-and-trade-offs) for implementation-based reasoning, alternatives and limitations; this explanation does not claim a team-wide framework comparison or measured performance advantage.

## Project Setup

### 1. Clone the repository

```bash
git clone https://github.com/shaima-taqatiq/Qaryati_Project.git
cd Qaryati_Project
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root based on `.env.example`:

```env
DB_HOST=127.0.0.1
DB_PORT=5433
DB_USERNAME=qaryati
DB_PASSWORD=REPLACE_LOCALLY
DB_DATABASE=qaryati
JWT_SECRET=REPLACE_LOCALLY
```

The database values above are local-development examples. Verify the target database before starting the backend: AppModule runs migrations at startup. `.env.example` deliberately contains a short, nonfunctional JWT placeholder; startup rejects it. Keep real configuration in the ignored, private `.env` file.

### Local JWT secret generation

From the repository root, create `.env` from `.env.example` only if `.env` does not already exist. Preserve existing private configuration. For a new configuration, the PowerShell command below replaces exactly one unchanged placeholder with 48 cryptographically random bytes encoded as hex (96 characters). It does not print the key, contact a database, or place the key in shell history. It refuses to replace an existing key or a configuration with duplicate JWT_SECRET entries.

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

Do not print, export, screenshot or commit the resulting key. Protect `.env` with local account permissions; Git ignore rules are not encryption. This is a new-configuration step, not an automatic rotation procedure: replacing an existing signing key invalidates tokens signed with it. Browser authentication stays disabled by default; its separate configuration requirements are documented in the [authentication architecture](docs/authentication-architecture.md#configuration-and-transport-boundary).

### First ADMIN provisioning: supported scope and remaining gap

The normal migrations create the user table and seed governorates; they do **not** create an ADMIN. `POST /api/v1/users` already requires an authenticated, enabled ADMIN, so it cannot bootstrap the first administrator. There is no normal-environment bootstrap command or public bootstrap endpoint in this repository.

The existing `scripts/run-postman-regression.cjs` provisions a disposable ADMIN only inside its own independently verified temporary PostgreSQL cluster. It uses runtime-only credentials (a generated password in CLI mode, or a hidden prompt in `--serve` mode), hashes the password with Argon2id and uses a parameterized insert. Its `--allow-test-writes` opt-in is mandatory. The CLI regression workflow cleans up that account with the owned cluster; the `--serve` mode is for the documented temporary Postman workflow. This test fixture mechanism is not an approved way to initialize an existing or shared database. See [isolated test setup](docs/postman-test-safety.md).

**Unresolved setup gap:** a normal installation still needs an approved, private operator provisioning procedure. This documentation does not invent a seed, publish credentials or authorize manual writes to a database. Agree the target database, operator access and credential handling before separately approving that procedure. Application startup can succeed with valid configuration, but an empty user table cannot provide an ADMIN login.

### 4. Run the Application with Docker Compose

Docker Compose starts both the PostgreSQL database and the NestJS API.

Before starting, create your local environment file from the example only if it does not already exist.

On Windows PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

On Linux/macOS:

```bash
cp -n .env.example .env
```

If `.env` already exists, do not overwrite it. Update its values in place if needed.

Configure your own local values, especially:

- `DB_PASSWORD`: a secure local database password.
- `JWT_SECRET`: a secure secret containing at least 32 characters.

Do not commit `.env` or share its credentials.

Build and start the services:

```bash
docker compose up --build -d
```

Check the service status:

```bash
docker compose ps
```

View API logs:

```bash
docker compose logs -f api
```

The API will be available at:

- API: `http://localhost:3000`
- Swagger documentation: `http://localhost:3000/api/docs`
- OpenAPI JSON: `http://localhost:3000/api/docs/openapi.json`

PostgreSQL is exposed on port `5433` on the host. The API connects to PostgreSQL internally through the Docker Compose service.

### 5. Stop the Application

Stop the containers without deleting the persistent database volume:

```bash
docker compose down
```

To start the existing setup again:

```bash
docker compose up -d
```

**Note:** PostgreSQL data is stored in a Docker volume and remains available after `docker compose down`. Do not use `docker compose down -v` unless you intentionally want to delete the database volume.

## Tests

See [Backend testing prerequisites and reproducibility](docs/testing-reproducibility.md) for the portable OpenAPI tool, optional Chrome/HTTPS runner, safe preflight commands and isolated-resource requirements. The tooling packaging phase does not rerun or replace historical evidence.

Run unit tests:

```bash
npm run test
```

**Legacy end-to-end command: not approved for execution until database isolation is established.** The existing `test:e2e` script includes tests that import AppModule and may load local database configuration and run startup migrations. Its historical setup flag is not an isolation check. Some expectations also predate the current JWT guards. Do not run it against the shared database or assume it is part of the database-free Jest suite. AppModule, migrations and the legacy tests are unchanged; isolation and updated expectations require a coordinated review.

For authentication, user-management, verification and audit database regression, use only the separately documented `test:rollback` or Postman provisioning harness after explicit approval for disposable test writes. These runners verify their own temporary database identity and never fall back to the shared database. No database tests were executed during this documentation update.

Run test coverage:

```bash
npm run test:cov
```

## Project Structure

The backend follows a modular NestJS architecture. Each major domain is organized into its own module with controllers, services, DTOs, and database entities where appropriate.

## Database Documentation

- [Entity Relationship Diagram (ERD)](docs/erd.md) — documents the approved database entities, attributes, and relationships.

## API Versioning

REST endpoints use the following versioning convention:

```text
/api/v1/...
```

## Landmark API documentation

- [Landmark API reference](docs/landmarks-api.md)
- [Landmark OpenAPI 3.0.3 specification](docs/landmarks.openapi.json)

## Authentication, Users and Verification API documentation

- [Authentication, Users and Verification API reference](docs/authentication-users-verification-api.md): implemented endpoints, roles, request/response schemas, examples, errors and limitations.
- [OpenAPI 3.0.3 specification](docs/authentication-users-verification.openapi.json): load in Swagger UI or import into a compatible documentation tool. No documentation server or external publication is required by this change.
- [Diala's implementation and security overview](docs/authentication-authorization-verification.md).
- [Dated scoped backend validation index](docs/backend-validation-index.md): results, evidence boundaries and local-report availability.
- [Postman isolated-environment configuration and cleanup](docs/postman-test-safety.md).
- [Sanitized isolated API test evidence](docs/postman-isolated-remediation-results.json).

Examples contain placeholders only. Never share .env, real credentials, live JWTs, or a populated Postman environment. Validation results and team-integration limits are dated in the API reference.

## Interactive Swagger UI

Run the backend with your existing private local configuration:

```powershell
npm.cmd install
npm.cmd run start:dev
```

Open [Swagger UI](http://localhost:3000/api/docs) (use your configured PORT if different). The downloadable contract is at [OpenAPI JSON](http://localhost:3000/api/docs/openapi.json). All UI assets are served locally. Documentation is public and read-only; actual API operations keep their existing authentication and authorization.

The UI serves the checked-in [team contract](docs/qaryati.openapi.json). The 12 module specifications share the same backend origin. Paths include their complete prefixes, including the unprefixed root, governorate and local-authority routes.

### Generate and verify the team contract

Edit the relevant module specification, then run these commands from the repository root:

```shell
node scripts/build-team-openapi.cjs
node scripts/build-team-openapi.cjs --check
node scripts/check-team-openapi-coverage.cjs
node --test scripts/team-openapi.test.cjs
npm test -- --runInBand --runTestsByPath src/documentation/swagger-ui.spec.ts
```

The builder checks component compatibility, operation IDs and local references. The coverage checker compares method/path pairs to registered NestJS controllers and exits unsuccessfully for missing or extra operations. Both checks run without a database. See the [API reference](docs/api-reference.md) for the verified counts and known limitations.

### Architecture and security

Swagger is presentation middleware mounted at the absolute `/api/docs` path. Both the UI and JSON download use the single checked-in OpenAPI contract; no controller decorators generate a competing document. A relative server origin preserves the current backend port and existing `/api/v1` paths. Palestinian-inspired branding is isolated in `src/documentation/swagger-theme.css`, copied to the build by Nest assets; method and response colors remain native. A small server-rendered semantic shell adds navigation derived from the same contract tags; the native Swagger mount and hash routing remain intact. The pinned HTML template mount is checked at startup, and integration tests cover the navigation and single mount. No client-side DOM rewriting or additional UI framework is used. All fonts use the local system stack and all Swagger assets are local. A low-opacity, locally embedded SVG fishnet-and-knot motif decorates the sidebar without scripts, remote images or animation. Role restrictions appear in operation descriptions or role extensions. NestJS guards enforce access at runtime. Error descriptions and synthetic examples are specific to the statuses applicable to each route.

Documentation is intentionally public; it does not bypass authentication on API controllers. JWTs remain in the page session, are not preconfigured and are cleared on refresh. The remote specification validator is disabled. Write requests still require an isolated disposable backend; Swagger does not provide Postman write guards. Deployment packaging must include the contract and built CSS.

For a short live presentation, follow the [safe discussion demonstration](docs/swagger-discussion-demo.md): Login → JWT Authorize → Authorized Request → Unauthorized/Forbidden Request → Verification.

Verified locally on 2026-11-19: build and 161 Jest tests across 19 suites passed. The final CSS rebuild passed all seven documentation integration tests. Desktop, tablet and mobile browser checks covered the layout, long paths, code/schema display, Authorize and visible keyboard focus, with no horizontal page overflow in the checked states. Browser login/Authorize produced an authenticated 200 and an unauthenticated 401. An independent temporary PostgreSQL run passed the unchanged Postman collection (76 requests, 248 assertions) and validated 66 actual responses across all eight documented operations against OpenAPI. This is not a full accessibility audit, deployment certification, or forced-500/rollback test.

### Try JWT authentication

1. Expand `POST /api/v1/auth/login`, select **Try it out**, replace the example placeholders with your locally provisioned test account, and select **Execute**.
2. Copy only `access_token` from a successful response. Select **Authorize**, paste the token into `bearerAuth` without the `Bearer ` prefix, then authorize and close the dialog.
3. Try `GET /api/v1/users` with an enabled ADMIN account: expect 200. Without authorization expect 401; an authenticated non-ADMIN receives 403. Role requirements are described per operation and shown through `x-required-roles`.
4. Use **Remove authorization** in the authorization dialog when finished. Authorization is not persisted across refreshes. Do not share tokens, screenshots containing credentials, response exports, or populated environments.

**Try it out sends real API requests.** Swagger does not execute Postman's safety scripts. Use reads for shared-database demonstrations. Any write demonstration must target an independently provisioned disposable database/backend with disposable accounts; a different port alone is not proof of isolation.

For a production build, run `npm.cmd run build` and `npm.cmd run start:prod` from the repository root. Deployment packages must retain `docs/qaryati.openapi.json` alongside `dist` and production dependencies; startup fails clearly if it is missing or invalid. Public documentation exposure in a deployed environment should be agreed with the team. The Swagger integration itself adds no API behavior; the subsequent backend security work adds login-only throttling, documented below.

## Team Development Workflow

Each team member works on their own Git branch.

1. Create or switch to your branch.
2. Implement your changes.
3. Commit the changes.
4. Push the branch to GitHub.
5. Open a Pull Request to `main`.
6. Another team member reviews the Pull Request.
7. The Pull Request is merged into `main`.

## License

This project is developed as a university software engineering project.

### Contract scope and presentation

Implemented Authentication, Users, Verification and ADMIN-only read-only Audit endpoints. Examples are synthetic documentation placeholders and are not database fixtures or usable credentials. This contract describes the local remediation working tree; it does not claim a merged or deployed release.

The full contract name is retained as compact specification metadata below the portal title. The short overview introduces the API; detailed scope and validation limitations belong in this README and the API reference.

## Backend security checks

See the [scoped backend validation evidence index](docs/backend-validation-index.md) for the latest completed runs dated 2026-11-21: the Audit Request ID index regression (836 Jest tests, 175 isolated PostgreSQL tests and build) and the earlier access-session API/Chrome/HTTPS validation are separate executions. Newman and Chrome were not rerun after the latest index migration. The index distinguishes complete Jest, isolated PostgreSQL, Newman, Chrome/cache, F19 and OpenAPI results, and labels ignored local-only report links. Earlier reports below retain their historical results. This documentation correction does not claim any new test execution or team integration/deployment approval.

Run `npm.cmd test -- --runInBand` for the default database-free suite, including actual JWT/RBAC Guards over HTTP and login throttling. Run `npm.cmd run test:rollback` separately for real PostgreSQL atomicity tests; its runner creates and verifies a new loopback-only cluster, never uses the shared database, and removes only its owned temporary files afterward. PostgreSQL tools must already be installed; see the [security validation guide](docs/backend-security-validation.md).

Bearer and browser login share **5 requests per 60000 ms per client IP per backend process**, returning **429 TOO_MANY_REQUESTS** with **Retry-After** when blocked. Configure LOGIN_RATE_LIMIT and LOGIN_RATE_LIMIT_WINDOW_MS privately; invalid values fail startup. JWT-protected reads are unaffected by login quota exhaustion. The limiter uses process-local memory, so trusted-proxy and multi-replica policies remain team deployment decisions.

An earlier security-phase snapshot passed **218 tests across 21 suites** and **8 PostgreSQL tests** (historical, not current totals). The verified TASK 6 Phase D results are **464 Jest tests, 50 PostgreSQL tests, 109 Newman requests / 702 assertions, 117 additional audit checks and 61 real Chrome/HTTPS checks**, with production build passing. See [historical Phase D/E evidence](docs/browser-auth-security-evidence.md). Guard tests use production wiring and real cryptographic JWT checks with mocked persistence; the rollback tests use real PostgreSQL, TypeORM and AuditService. Earlier live-probe results and their limitations remain in historical sanitized security evidence (historical local evidence; not distributed in this branch); use the validation index for the later dated runs and the safety guide for current isolated execution instructions. No passwords, signing secrets, runtime JWTs or populated Postman environments are included.

## Automated security and administration regression

Run the existing Postman collection with explicit write opt-in against an independently verified disposable PostgreSQL cluster:

```powershell
npm.cmd run test:postman -- --allow-test-writes
```

This builds the app, provisions and verifies its own database, executes the complete collection with the unchanged 5-per-minute login limit, checks correlated CREATE/UPDATE/review audit records, and tears down only its owned resources. No shared database or `.env` is used. See [Postman Runner setup and safety](docs/postman-test-safety.md) for the one-click UI workflow (`--serve`), prerequisites, intentional pacing, secret handling and honest skip reporting. New sanitized execution results are written exclusively to `.tmp/validation/postman-<UUID>/newman-results.json`; the runner prints the exact location. The former `docs/postman-automated-regression-results.json` is historical evidence, not the current output destination. Generated reports are ignored local artifacts; publication requires separate review and approval.

### ADMIN audit inspection

[Audit Log Viewer contract, privacy and limits](docs/audit-log-viewer.md) describes `GET /api/v1/audit-logs`, its filters, pagination and exact string BIGINT IDs. The same endpoint is available in Swagger and the existing isolated Postman regression workflow. See the [current dated validation index](docs/backend-validation-index.md); the Audit Viewer implementation-stage report (historical local evidence; not distributed in this branch) remains historical evidence.

## Browser authentication architecture and evidence

Browser authentication is **disabled by default**. Existing `POST /api/v1/auth/login` and the Bearer Postman workflow retain their response contracts. The optional HTTPS browser flow uses HttpOnly cookies, exact trusted Origins and signed session-bound CSRF; it never returns its JWT in JSON. The future React frontend is not part of this repository. Browser logout revokes the current registered session before clearing cookies. Bearer logout revokes its current session; logout-all revokes all sessions for the authenticated user. Account deactivation revokes sessions atomically with the status change and Audit, and reactivation does not restore them. Requests already authorized may finish; later requests using a revoked JWT are rejected. There is no refresh token.

- [Authentication architecture, configuration and engineering decisions](docs/authentication-architecture.md).
- [Authentication, users and verification reference](docs/authentication-users-verification-api.md). The team Swagger UI includes this module and omits cookies on outgoing requests.
- [Phase D executed security evidence and limitations](docs/browser-auth-security-evidence.md).
- [ADR 004: dual transports](docs/adr/004-dual-authentication-transports.md), [ADR 005: cookies/CSRF/Origin](docs/adr/005-browser-cookie-csrf-origin.md), [ADR 006: original session lifecycle, superseded locally](docs/adr/006-browser-session-lifecycle.md); its replacement decision is documented in [Access Session Management](docs/access-session-management.md).

Read the configuration and isolation requirements before enabling browser auth anywhere. Documentation does not enable it, configure a production proxy/certificate, or authorize writes against the shared database. Phase E documentation validation is recorded separately from Phase D live execution.

### Access-session revocation

[Access Session Management](docs/access-session-management.md) describes PostgreSQL-backed revocation, logout/logout-all, account deactivation and the required coordinated legacy-token cutover. This is local work pending team review. Do not start this build against an existing database before team approval of the automatically registered session-registry and Audit Request ID index migrations. See [migration validation and deployment limits](docs/auth-database-profiling.md#local-implementation-and-migration-validation) and the [local delivery manifest](docs/backend-delivery-manifest.md).
