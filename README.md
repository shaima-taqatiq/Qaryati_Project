# Qaryati – Palestinian Villages Knowledge Platform

Qaryati is a REST API (plus an optional web frontend) for structured, sourced information about Palestinian villages: identity and administration, names and name origins, geography, population, history, landmarks, cultural elements, facilities, economic activities and data sources. Content is reviewed through a verification workflow, every change is audited, and access is role-based (ADMIN, EDITOR, VERIFIER, VIEWER).

> Status (2026-11-27, `main` at `f2aad0d`): backend, Docker, Swagger and team performance work are merged. Open items with owners are listed under [Known open items](#known-open-items) and in [final integration fixes](docs/final-integration-fixes.md).

## Contents

- [Technology stack](#technology-stack)
- [Project structure](#project-structure)
- [Quick start with Docker](#quick-start-with-docker)
- [Run with npm (without the API container)](#run-with-npm-without-the-api-container)
- [Environment variables](#environment-variables)
- [First ADMIN account](#first-admin-account)
- [API and Swagger UI](#api-and-swagger-ui)
- [Tests](#tests)
- [Frontend (optional)](#frontend-optional)
- [Known open items](#known-open-items)
- [Architecture decision records](#architecture-decision-records)
- [Documentation index](#documentation-index)
- [Team workflow](#team-workflow)

## Technology stack

| Area | Technology |
|---|---|
| Runtime / framework | Node.js 24, NestJS 12, TypeScript 6 |
| Persistence | PostgreSQL 16 (Docker), TypeORM 1.1 with explicit migrations (`synchronize: false`) |
| Security | JWT Bearer (`@nestjs/jwt`) with a PostgreSQL session registry, Argon2id, role guards, login throttling, optional HttpOnly-cookie + CSRF browser flow |
| Validation | class-validator / class-transformer through a global `ValidationPipe` |
| API docs | OpenAPI 3.0.3 team contract served by `swagger-ui-express` at `/api/docs` |
| Tests | Jest 30, node:test, Newman (Postman), k6, oxlint |
| Packaging | Docker multi-stage image + Docker Compose |
| Frontend | React 19, Vite 7, Tailwind 4, Playwright (separate package in `frontend/`) |

Why this stack: [technology choices and trade-offs](docs/authentication-architecture.md#technology-choices-and-trade-offs). Architecture overview with diagrams: [docs/architecture.md](docs/architecture.md).

## Project structure

```text
src/
  main.ts                 bootstrap: global filter, ValidationPipe, Swagger, listen
  app.module.ts           TypeORM root, migrations list, feature modules
  auth/  users/  audit/  verification/        security, accounts, audit, review
  village/  source/  population/  geography/  history/
  landmark/  cultural-element/  facility/  economic-activity/  geocoding/
  common/                 guards, decorators, errors, filter, logging, request id
  database/migrations/    TypeORM migrations (+ sql/V1..V6)
  documentation/          Swagger UI mount, shell and theme
test/                     legacy e2e, P3 PostgreSQL integration, security and live tests
tests/performance/        k6 scripts, seed/cleanup SQL, results
scripts/                  OpenAPI builder/validator, isolated runners, local runtime
postman/                  Postman collections and environments (placeholders only)
docs/                     architecture, ERD, API reference, OpenAPI, ADRs, evidence
frontend/                 optional React frontend
Dockerfile, docker-compose.yml
```

Each feature module has controllers, services, DTOs, entities and mappers. Some also have policies and facades. See [layers and dependency direction](docs/architecture.md#3-layers-and-dependency-direction).

## Quick start with Docker

Requirements: Docker Desktop (or Docker Engine) with Compose v2.

1. Create `.env` from the example, but only if it does not exist yet:

   ```powershell
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }   # Windows PowerShell
   ```

   ```bash
   cp -n .env.example .env                                     # Linux/macOS
   ```

2. Edit `.env`. Set `DB_PASSWORD` to a private local password and generate `JWT_SECRET` ([below](#generate-jwt_secret)). Never commit or share `.env`.

3. Build and start PostgreSQL and the API:

   ```bash
   docker compose up --build -d
   docker compose ps          # postgres "healthy", api "running"
   docker compose logs -f api # wait for "Nest application successfully started"
   ```

   On startup the API applies all 8 migrations to the empty database.

4. Open:
   - API: `http://localhost:3000/api/v1/...`
   - Swagger UI: `http://localhost:3000/api/docs`
   - OpenAPI JSON: `http://localhost:3000/api/docs/openapi.json`
   - PostgreSQL from the host: `127.0.0.1:5433` (inside Compose the API uses `postgres:5432`)

5. Stop with `docker compose down`. Data stays in the `qaryati_postgres_data` volume. `docker compose down -v` deletes the database volume permanently. Use it only when you really want an empty database.

A fresh database has no users. Read [First ADMIN account](#first-admin-account) before you try to log in.

### Upgrading from the earlier Compose setup

The earlier Compose file created a container named `qaryati-postgres` whose data lives in an anonymous volume. **That data is not migrated.** The current setup starts with a new, empty named volume (`<project>_qaryati_postgres_data`).

The old container carries this project's Compose labels (project name = folder name, service `postgres`). Running `docker compose up` from the same folder therefore replaces that container with the new service definition. Running `docker compose down -v` also deletes its anonymous volume. To keep the old database untouched, either:

- start the new stack under another project name, for example `docker compose -p qaryati_v2 up --build -d` (and use the same `-p` for `ps`, `logs`, `exec` and `down`), and keep the old container stopped because both use host port 5433; or
- back the old database up first (`pg_dump` from the old container).

### Generate JWT_SECRET

Run once from the repository root after creating `.env`. It replaces the unchanged `REPLACE_LOCALLY` placeholder with 48 random bytes (96 hex characters). It does not print the key and refuses to touch an existing key. Startup rejects secrets shorter than 32 characters.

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

On Linux/macOS, pipe the same script into `node` with a quoted heredoc (`node <<'EOF' ... EOF`). Replacing an existing key invalidates every token signed with it.

## Run with npm (without the API container)

Requirements: Node.js 24 and a reachable PostgreSQL. The simplest option is the Compose database: `docker compose up -d postgres`.

```bash
npm ci
npm run start:dev          # watch mode, http://localhost:3000
npm run build && npm run start:prod
```

With `DB_HOST=127.0.0.1` and `DB_PORT=5433` in `.env`, the API uses the Compose database. **The API runs migrations on whatever database `.env` points to**, so check the target first (`DB_RUN_MIGRATIONS=false` disables this). A production build needs `docs/qaryati.openapi.json` next to `dist/`. Startup fails clearly without it.

Integrated local installation (HTTPS frontend + backend + owned PostgreSQL cluster): `npm run local:preflight:source`, then `npm run local:start`, then open `https://localhost:52517/`. See [local runtime](docs/local-runtime.md) and [local handover](docs/LOCAL-HANDOVER.md). Do not reinitialize an existing installation.

On Windows PowerShell, use `npm.cmd` if script execution blocks `npm`.

## Environment variables

| Variable | Required | Default / notes |
|---|---|---|
| `DB_PASSWORD` | yes | Compose refuses to start without it. |
| `JWT_SECRET` | yes | At least 32 characters; see [Generate JWT_SECRET](#generate-jwt_secret). |
| `DB_USERNAME`, `DB_DATABASE` | no | `qaryati` / `qaryati` |
| `DB_HOST`, `DB_PORT` | no | `127.0.0.1` / `5433` for npm. Compose overrides them inside the API container (`postgres` / `5432`). `DB_PORT` is also the host port of the Compose database. |
| `PORT` | no | `3000` (fixed to 3000 in Compose) |
| `DB_RUN_MIGRATIONS` | no | `true`; `false` skips startup migrations |
| `LOGIN_RATE_LIMIT`, `LOGIN_RATE_LIMIT_WINDOW_MS` | no | `5` requests per `60000` ms per client IP per process |
| `NOMINATIM_SEARCH_URL`, `NOMINATIM_USER_AGENT`, `NOMINATIM_LANGUAGE`, `NOMINATIM_ALLOW_PUBLIC`, `GEOCODING_*` | no | Geocoding is disabled while `NOMINATIM_SEARCH_URL` is empty. See `.env.example`. |
| `BROWSER_AUTH_ENABLED` and `BROWSER_AUTH_*` | no | Browser cookie authentication, `false` by default. See [configuration and transport boundary](docs/authentication-architecture.md#configuration-and-transport-boundary). |
| `APP_HOST` | no | Optional bind address, loopback only |
| `QARYATI_TEST_PG_BIN`, `QARYATI_TEST_K6`, `TEST_DB_NAME` | tests only | PostgreSQL bin directory and k6 path for isolated runners; integration test database name (default `qaryati_test`) |

`.env.example` lists every variable that Docker needs. `.env` is git-ignored and Docker-ignored.

## First ADMIN account

**Known gap (open item F5): there is no documented, team-approved way to create the first ADMIN in a Docker (or any normal) installation.**

- Migrations create the tables and seed governorates, but no users.
- `POST /api/v1/users` requires an authenticated ADMIN, so it cannot create the first one.
- `npm run local:bootstrap-admin -- --approve-first-admin` exists, but it works only on the [local runtime](docs/local-runtime.md#first-real-admin--separate-approval-required)'s own PostgreSQL cluster (interactive, confirmation `CREATE FIRST ADMIN`). It does not target the Docker database.
- The isolated test runners (Postman, k6, rollback) create disposable ADMINs only inside their own temporary clusters.

Until the owners agree on a procedure (see [F5](docs/final-integration-fixes.md#f5-first-admin-in-docker)), creating the first ADMIN is a manual operator step. Never publish the credentials. After that, create every other account through `POST /api/v1/users` as ADMIN.

## API and Swagger UI

- Base path `/api/v1/...`; `GET /` is the protected application root.
- Every route requires `Authorization: Bearer <access_token>` except `POST /api/v1/auth/login` and the optional browser-login routes.
- Tokens live 900 s, there is no refresh token, and logout revokes the registered session ([access sessions](docs/access-session-management.md)).
- Login is limited to **5 requests per 60 s per client IP per backend process** and returns `429` with `Retry-After` beyond that.
- Errors use one envelope: `statusCode`, `code`, `message`, `requestId`, `timestamp`, `path`, `fieldErrors` ([error model](docs/error-model.md)).

**Swagger UI** at `http://localhost:3000/api/docs` serves the checked-in team contract [`docs/qaryati.openapi.json`](docs/qaryati.openapi.json): 84 operations in 20 tags, generated from 12 module specifications. The documentation itself is public and read-only, and every operation keeps its own authentication.

Try JWT authentication:

1. Expand `POST /api/v1/auth/login`, select **Try it out**, enter your own local test account and select **Execute**.
2. Copy only `access_token`, select **Authorize** and paste it into `bearerAuth` without the `Bearer ` prefix.
3. `GET /api/v1/users` as an enabled ADMIN returns 200. Without a token it returns 401; a non-ADMIN gets 403. Role requirements appear per operation (`x-required-roles`).
4. Select **Remove authorization** when finished. Authorization is not persisted across page refreshes.

**Try it out sends real requests.** Use reads against shared data. Write demonstrations need a disposable database and accounts. Live demo script: [swagger-discussion-demo](docs/swagger-discussion-demo.md).

After editing a module specification, regenerate and verify the contract:

```bash
node scripts/build-team-openapi.cjs            # rewrites docs/qaryati.openapi.json
node scripts/build-team-openapi.cjs --check    # fails if the contract is stale
node scripts/check-team-openapi-coverage.cjs   # contract vs registered controllers
node --test scripts/team-openapi.test.cjs
```

## Tests

| What | Command | Needs |
|---|---|---|
| Type check | `npx tsc --noEmit -p tsconfig.json` | nothing |
| Unit / HTTP guard tests (Jest) | `npm test -- --runInBand` | nothing (no database) |
| Coverage | `npm run test:cov` | nothing |
| Lint | `npm run lint` | nothing. Currently fails on teammates' test scripts, see [F1](docs/final-integration-fixes.md#f1-lint-errors-in-test-scripts) |
| OpenAPI | the four commands above, plus `npm run build && npm run validate:openapi` | nothing |
| Local-runtime safety | `npm run test:local-safety` | nothing |
| P3 PostgreSQL integration | see below | local `qaryati_test` database |
| PostgreSQL rollback / atomicity | `npm run test:rollback` | PostgreSQL server binaries (`QARYATI_TEST_PG_BIN`); creates its own temporary cluster |
| Legacy e2e | `npm run test:e2e -- --runInBand` | **only** against a disposable `*_test` database (it runs migrations). Currently failing, see [F3](docs/final-integration-fixes.md#f3-legacy-e2e-suite) |
| k6 read smoke | [performance-p3.md](docs/performance-p3.md#procedure-current-docker-setup) steps 1–6 with `PROFILE=smoke` | Docker (`grafana/k6:2.2.0`), seeded `qaryati_test` |
| k6 team write | `node frontend/scripts/run-team-write-isolated.cjs --allow-test-writes --k6` | native k6 (`QARYATI_TEST_K6`), PostgreSQL binaries; own temporary cluster |

**P3 integration suites.** Create the test database once (with Compose: `docker compose exec postgres psql -U qaryati -d postgres -c "CREATE DATABASE qaryati_test"`). The helper connects with the `DB_*` values from `.env`, accepts only a local host and a name ending in `_test`, and never uses `DB_DATABASE`. Run the suites one at a time, with the schema suite last:

```bash
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-geography.json  --runInBand --runTestsByPath test/geography/geography.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-history.json    --runInBand --runTestsByPath test/history/history.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-population.json --runInBand --runTestsByPath test/population/population-workflow.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-population.json --runInBand --runTestsByPath test/population/population-schema.int-spec.ts
```

Details and isolation rules: [P3 test evidence](docs/test-evidence-p3.md). k6 fixtures are removed with `tests/performance/p3-cleanup.sql` (only on `qaryati_test`).

**Approval-gated suites** (they create disposable accounts and write data in their own temporary clusters): `npm run test:postman -- --allow-test-writes`, `npm run test:chrome:opt-in -- --allow-test-writes`, `npm run benchmark:auth:opt-in -- --allow-test-writes` and `npm run test:local-runtime:opt-in`. They were not re-run in the final integration; the evidence was committed by their owner, see the [validation index](docs/backend-validation-index.md) and [testing reproducibility](docs/testing-reproducibility.md). Each has a `--preflight-only` mode.

Latest results of the final integration run: [final integration fixes](docs/final-integration-fixes.md#final-verification-run).

## Frontend (optional)

`frontend/` is a separate npm package: `cd frontend && npm ci && npm run dev` serves it on `http://127.0.0.1:5173`. Against the real backend it is used through the integrated local installation above, which serves `frontend/dist` over HTTPS with browser cookie authentication. See [frontend README](frontend/README.md) and [integration coverage](frontend/INTEGRATION.md).

## Known open items

| ID | Item | Owner |
|---|---|---|
| F1 | `npm run lint` fails: 53 `no-floating-promises` errors in `test/**/*.cjs` node:test scripts | Diala (9 files in `test/security/`), Ahmad (`test/live/landmark-*.cjs`) |
| F3 | Legacy e2e: 10/10 suites fail (guard dependencies missing in test modules, `auth_session` FK in cleanup, `GET /` expects 200) | Ahmad (6 module suites), Shaima (3 village suites + `app.e2e-spec.ts`) |
| F5 | No approved first-ADMIN procedure for Docker / normal installations | Shaima (Docker) with Diala (bootstrap code) |

The other findings and their status are in [final integration fixes](docs/final-integration-fixes.md).

## Architecture decision records

| ADR | Decision | Status |
|---|---|---|
| [001](docs/adr/001-database-migrations.md) | Schema managed by explicit migrations | Accepted |
| [002](docs/adr/002-layered-architecture.md) | Layered backend architecture | Accepted |
| [003](docs/adr/003-optimistic-concurrency.md) | Optimistic concurrency with `version` | Accepted |
| [004](docs/adr/004-raw-sql-historical-timeline.md) | Raw SQL for the historical event timeline | Accepted |
| [005](docs/adr/005-population-concurrency-and-consistency.md) | Population concurrency and consistency | Accepted |
| [006](docs/adr/006-defer-historical-timeline-index.md) | Defer the historical timeline index | Superseded by 008 |
| [007](docs/adr/007-history-review-workflow.md) | History review workflow | Accepted |
| [008](docs/adr/008-historical-timeline-index.md) | Add the historical timeline index | Accepted, supersedes 006 |
| [009](docs/adr/009-dual-authentication-transports.md) | Dual Bearer JWT and browser cookie authentication (formerly 004) | Accepted |
| [010](docs/adr/010-browser-cookie-csrf-origin.md) | Browser cookie, CSRF and Origin protection (formerly 005) | Accepted |
| [011](docs/adr/011-browser-session-lifecycle.md) | Browser session lifetime and deferred revocation (formerly 006) | Superseded by the [access session registry](docs/access-session-management.md) |

Proposed but not written (need their owners): stack choice NestJS + TypeORM + PostgreSQL, JWT Bearer with the access-session registry (would supersede 011), Docker Compose packaging. See [final integration fixes](docs/final-integration-fixes.md#adr-numbering).

## Documentation index

**Start here:** [architecture](docs/architecture.md) · [ERD](docs/erd.md) · [API reference](docs/api-reference.md) · [team OpenAPI contract](docs/qaryati.openapi.json) · [final integration fixes](docs/final-integration-fixes.md)

### Architecture and design

| Document | Content |
|---|---|
| [architecture.md](docs/architecture.md) | Runtime, module and layer diagrams; cross-cutting concerns; containers |
| [decisions.md](docs/decisions.md) | Numbered project decisions (error model, slugs, verification, passwords...) |
| [adr/](docs/adr/) | Architecture decision records 001–011 ([index](#architecture-decision-records)) |
| [authentication-architecture.md](docs/authentication-architecture.md) | Auth design, configuration, technology trade-offs |
| [error-model.md](docs/error-model.md) | Error response fields and codes |
| [security-threat-model.md](docs/security-threat-model.md) | Threat model and risk assessment |
| [future-refactoring.md](docs/future-refactoring.md) | Proposed future improvements (item 1 predates JWT auth) |

### Database

| Document | Content |
|---|---|
| [erd.md](docs/erd.md) | Entities, attributes, relationships, migration notes |
| [auth-database-profiling.md](docs/auth-database-profiling.md) | Auth/users/audit query profiling and migration validation |
| [audit-request-id-index-experiment.md](docs/audit-request-id-index-experiment.md) | Audit request-id index before/after |
| [verification-data-integrity.md](docs/verification-data-integrity.md) | Verification integrity and concurrency |

### API reference

| Document | Content |
|---|---|
| [api-reference.md](docs/api-reference.md) | Villages, lookups, names, sources, population, geography, history |
| [landmarks-api.md](docs/landmarks-api.md) | Landmarks |
| [authentication-users-verification-api.md](docs/authentication-users-verification-api.md) | Auth, users, verification, audit HTTP contract |
| [audit-log-viewer.md](docs/audit-log-viewer.md) | `GET /api/v1/audit-logs` |
| [users-pagination.md](docs/users-pagination.md) | Paginated user management |
| [access-session-management.md](docs/access-session-management.md) | Session registry, logout, revocation |
| [swagger-discussion-demo.md](docs/swagger-discussion-demo.md) | Swagger presentation script |

### OpenAPI specifications

[qaryati.openapi.json](docs/qaryati.openapi.json) is the generated team contract served by Swagger. Its module sources are [application](docs/application.openapi.json), [authentication-users-verification](docs/authentication-users-verification.openapi.json), [villages](docs/villages.openapi.json), [sources](docs/sources.openapi.json), [population](docs/population.openapi.json), [geography](docs/geography.openapi.json), [history](docs/history.openapi.json), [landmarks](docs/landmarks.openapi.json), [cultural-elements](docs/cultural-elements.openapi.json), [facilities](docs/facilities.openapi.json), [economic-activities](docs/economic-activities.openapi.json) and [geocoding](docs/geocoding.openapi.json).

### Security

| Document | Content |
|---|---|
| [authentication-authorization-verification.md](docs/authentication-authorization-verification.md) | Auth, RBAC, users, verification and audit overview |
| [backend-security-validation.md](docs/backend-security-validation.md) | How to run the security validation safely |
| [advanced-auth-security-validation.md](docs/advanced-auth-security-validation.md) | Concurrency and advanced auth coverage |
| [browser-auth-security-evidence.md](docs/browser-auth-security-evidence.md) | Browser auth evidence (historical Phase D/E) |
| [final-security-validation.md](docs/final-security-validation.md) | Final auth/users/verification/audit validation |
| [jwt-temporal-validation.md](docs/jwt-temporal-validation.md) | Token time-claim validation |
| [login-timing-mitigation.md](docs/login-timing-mitigation.md) | Login credential-work timing mitigation |
| [operational-logging.md](docs/operational-logging.md) | Structured operational logging (F19) |

### Testing and evidence

| Document | Content |
|---|---|
| [testing-reproducibility.md](docs/testing-reproducibility.md) | Prerequisites, preflight modes, report locations |
| [backend-validation-index.md](docs/backend-validation-index.md) | Dated index of backend validation runs |
| [test-evidence-p3.md](docs/test-evidence-p3.md) | Population, geography, history test evidence (2026-11-01) |
| [final-integration-evidence.md](docs/final-integration-evidence.md) · [final-integration-results.json](docs/final-integration-results.json) | Integrated validation, 2026-11-23 |
| [verification-demonstration.md](docs/verification-demonstration.md) | Verification acceptance and isolated demo |
| [postman-test-safety.md](docs/postman-test-safety.md) | Isolated Postman regression and safety |
| [postman-api-testing.md](docs/postman-api-testing.md) | Postman testing guide (Arabic) |
| Postman results | [execution](docs/postman-execution-results.json), [isolated remediation](docs/postman-isolated-remediation-results.json), [landmark](docs/landmark-postman-results.json), [cultural element](docs/cultural-element-postman-results.json), [economic activity](docs/economic-activity-postman-results.json), [facility](docs/facility-postman-results.json), [source](docs/source-postman-results.json), [external API](docs/external-api-postman-results.json), [desktop screenshot](docs/images/diala-postman-desktop-2026-10-30.png) |
| [final-integration-fixes.md](docs/final-integration-fixes.md) | Final integration findings, fixes and verification (2026-11-27) |

### Performance

| Document | Content |
|---|---|
| [team-performance-report.md](docs/team-performance-report.md) | Team read/write k6 validation (2026-11-27) |
| [performance-p3.md](docs/performance-p3.md) | P3 read benchmark, timeline index before/after, reproduction steps |
| [performance-baseline.md](docs/performance-baseline.md) | Villages list baseline (k6) |
| [authentication-performance.md](docs/authentication-performance.md) | Auth and access-session performance |
| [individual-performance-validation.md](docs/individual-performance-validation.md) | Auth and audit performance provenance |
| [k6-authenticated-validation.md](docs/k6-authenticated-validation.md) · [json](docs/k6-authenticated-validation.json) | Authenticated users k6 run |
| [tests/performance/results/](tests/performance/results/) | Raw k6 summaries |

### Local runtime, handover and delivery

| Document | Content |
|---|---|
| [LOCAL-HANDOVER.md](docs/LOCAL-HANDOVER.md) | Start, stop and recovery of the integrated local installation |
| [local-runtime.md](docs/local-runtime.md) | Persistent local runtime, first ADMIN on the owned cluster |
| [final-integration-delivery.md](docs/final-integration-delivery.md) | Integrated contribution delivery |
| [backend-delivery-manifest.md](docs/backend-delivery-manifest.md) | Backend delivery manifest |
| [delivery/](docs/delivery/) | [File inventory](docs/delivery/current-file-inventory.md), traceability updates (JSON) and the traceability workbook (xlsx) |

### Team items and contributions

| Document | Content |
|---|---|
| [team-items-p3.md](docs/team-items-p3.md) | Issues found during P3 in shared or other members' code |
| [diala-backend-contribution.md](docs/diala-backend-contribution.md) | Backend, authentication and security contribution |
| [diala-source-comment-inventory.md](docs/diala-source-comment-inventory.md) | Source comment review inventory |

### Frontend

[frontend/README.md](frontend/README.md) · [frontend/INTEGRATION.md](frontend/INTEGRATION.md) · [frontend/VALIDATION.md](frontend/VALIDATION.md)

## Team workflow

1. Work on your own branch.
2. Commit, push and open a pull request to `main`.
3. Another team member reviews it.
4. Merge after approval.

Never commit `.env`, real credentials, live JWTs or populated Postman environments.

## License

University software engineering project.
