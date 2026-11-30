# Qaryati architecture

Built from the code on branch `mohannd-docs` (main `f2aad0d`), 2026-11-27. File references are the source of truth; update this page when they change.

## 1. Runtime view

```mermaid
flowchart LR
  subgraph Clients
    SW["Swagger UI (browser)"]
    PM["Postman / k6 / curl"]
    FE["frontend/ React 19 + Vite SPA"]
  end

  PROXY["Local HTTPS proxy<br/>scripts/local-runtime/https.cjs<br/>serves frontend/dist, forwards /api/*"]

  subgraph Compose["docker compose (docker-compose.yml)"]
    subgraph API["api container: node:24, dist + docs, port 3000"]
      direction TB
      MW["RequestIdMiddleware<br/>X-Request-Id, request context,<br/>F19 completion log"]
      G["Global guards (AuthModule APP_GUARD, in order)<br/>SensitiveResponseCache, LoginRateLimit,<br/>JwtAuth, BrowserCsrf, Roles"]
      VP["Global ValidationPipe<br/>whitelist, forbidNonWhitelisted, transform"]
      C["Controllers /api/v1/..."]
      S["Services + Policies + Facades"]
      AU["AuditService.record(manager)<br/>inside the caller's transaction"]
      ORM["TypeORM<br/>Repository, QueryBuilder,<br/>parameterized raw SQL, transactions"]
      EF["HttpExceptionFilter<br/>shared error envelope + requestId"]
      DOC["setupSwaggerUi<br/>/api/docs from docs/qaryati.openapi.json"]
      MW --> G --> VP --> C --> S --> ORM
      S --> AU --> ORM
      C -. exceptions .-> EF
    end
    DB[("postgres:16<br/>volume qaryati_postgres_data<br/>host 5433 to 5432")]
  end

  NOM["Nominatim-compatible geocoder (HTTPS)<br/>optional, NOMINATIM_SEARCH_URL"]

  SW --> DOC
  SW --> MW
  PM --> MW
  FE --> PROXY --> MW
  ORM --> DB
  API -- "8 migrations at startup<br/>(DB_RUN_MIGRATIONS)" --> DB
  S -- "GeocodingService, NominatimProvider (fetch)" --> NOM
```

Nest order per request: middleware, guards, pipes, controller, filter. All routes require a valid JWT unless marked `@Public()`; only `POST /api/v1/auth/login`, browser login and `GET /api/v1/auth/browser/csrf` are public. Swagger is plain Express middleware mounted before the Nest routes (`src/documentation/swagger-ui.ts`) and is public and read-only.

## 2. Module view

```mermaid
flowchart TB
  APP["AppModule<br/>TypeORM root, ConfigModule, migrations list"]

  subgraph Security["Security and accounts"]
    AUTH["AuthModule<br/>login, browser login, JWT, throttler,<br/>5 global guards"]
    USERS["UsersModule"]
    SESS["AccessSessionModule<br/>auth_session registry"]
    VER["VerificationModule<br/>village names / origins review"]
  end

  subgraph Domain["Village domain"]
    VIL["VillageModule<br/>governorates, local authorities,<br/>villages, names, origins<br/>exports VillageFacade"]
    SRC["SourceModule<br/>exports SourceFacade"]
    POP["PopulationModule"]
    GEO["GeographyModule<br/>location, nearby places"]
    HIS["HistoryModule<br/>overview, events timeline"]
    LAN["LandmarkModule"]
    CUL["CulturalElementModule"]
    FAC["FacilityModule"]
    ECO["EconomicActivityModule"]
    GC["GeocodingModule<br/>GEOCODING_PROVIDER = NominatimProvider"]
  end

  subgraph Shared["Shared infrastructure"]
    AUD["AuditModule<br/>exports AuditService, GET /audit-logs"]
    LOG["CommonLoggingModule<br/>OperationalLoggerService"]
  end

  APP --> AUTH & USERS & VER & VIL & SRC & POP & GEO & HIS & LAN & CUL & FAC & ECO & GC & LOG
  AUTH --> USERS & SESS
  USERS --> AUD & SESS
  VER --> AUD
  VIL --> SRC
  SRC --> AUD
  POP --> AUD & SRC & VIL
  GEO --> AUD & VIL
  HIS --> AUD & SRC & VIL
  LAN --> AUD & SRC & VIL
  CUL --> AUD & SRC & VIL
  FAC --> AUD & VIL
  ECO --> AUD & VIL
  GC --> VIL
```

Arrows are Nest `imports`. There is no `forwardRef` in `src/`, so the graph is acyclic.

## 3. Layers and dependency direction

| Layer | Responsibility | Where |
|---|---|---|
| Controller | HTTP mapping, `@Roles(...)`, ID pipes, DTO binding. No persistence access (no Repository, DataSource or EntityManager in any `*.controller.ts`). | `src/*/controllers/`, `src/*/*.controller.ts` |
| Service | Use cases, transactions, calls to policies, facades and `AuditService`. | `src/*/services/`, `src/*/*.service.ts` |
| Policy | Pure business rules (status transitions, review rules). No TypeORM imports. | `src/{population,geography,history,village}/policies/` |
| Facade | Narrow cross-module contracts: `VillageFacade` (used by 8 modules), `SourceFacade` (used by 5). | `src/village/facades/`, `src/source/facades/` |
| Mapper / DTO | Response projection and request validation (class-validator). | `src/*/mappers/`, `src/*/dto/` |
| Persistence | TypeORM entities and repositories. QueryBuilder where filtering is needed. Parameterized raw SQL only where measured or locking needs require it: history timeline (ADR 004), population group advisory lock (ADR 005), last-active-admin lock in `UsersService`. | `src/*/entities/`, services |
| Database | PostgreSQL 16 in Docker. The isolated test runners use the locally installed PostgreSQL (`QARYATI_TEST_PG_BIN`, 17 by default). Schema only through migrations, `synchronize: false` (ADR 001). | `src/database/migrations/` |

Dependencies point downward only: controller, service (+ policy, facade), TypeORM, PostgreSQL. Feature modules depend on `AuditModule`, `VillageModule` and `SourceModule`, never on each other. One exception: `GeocodingService` uses the exported `VillageService` directly instead of `VillageFacade`.

## 4. Cross-cutting concerns

| Concern | Implementation |
|---|---|
| Request ID | `RequestIdMiddleware` accepts a valid inbound `X-Request-Id` or generates a UUID, echoes it, stores it in `requestContext` (AsyncLocalStorage) for audit and logs. |
| Logging | `OperationalLoggerService` (F19 structured request-completion logs), used by the middleware and the exception filter. See [operational logging](operational-logging.md). |
| Authentication | `JwtAuthGuard` verifies the token (`AccessTokenService`), checks the `auth_session` registry (`AccessSessionService`) and reloads role and enabled status through `UsersService`. Bearer is the default transport. |
| Browser auth / CSRF | Optional, `BROWSER_AUTH_ENABLED=false` by default. HttpOnly cookie, exact trusted origins, signed session-bound CSRF (`BrowserCsrfGuard`, `CsrfService`). See ADR 009 and ADR 010. |
| Authorization | `RolesGuard` with `@Roles(...)` metadata (ADMIN, EDITOR, VERIFIER, VIEWER). |
| Login throttling | `LoginRateLimitGuard` (Nest throttler): 5 requests per 60 s per client IP per process by default (`LOGIN_RATE_LIMIT`, `LOGIN_RATE_LIMIT_WINDOW_MS`). |
| Cache headers | `SensitiveResponseCacheGuard` marks sensitive responses `no-store`. |
| Validation | Global `ValidationPipe` (`src/main.ts`): unknown fields rejected, errors returned as `VALIDATION_ERROR` with `fieldErrors`. |
| Errors | Global `HttpExceptionFilter`: envelope `{statusCode, code, message, requestId, timestamp, path, fieldErrors?}` ([error model](error-model.md)). PostgreSQL constraint errors are mapped in `src/common/errors/db-errors.ts`. |
| Audit | `AuditService.record(manager, ...)` writes `audit_log` with the caller's `EntityManager`, so the change and its audit row commit or roll back together. Read through `GET /api/v1/audit-logs` (ADMIN). |
| Concurrency | `version` columns with `409` on stale writes (ADR 003). Population groups also use advisory locks (ADR 005). |
| Passwords | Argon2id (`src/users/security/password-hashing.ts`). |

## 5. External geocoding provider

`GeocodingController` calls `GeocodingService`, which uses the `GEOCODING_PROVIDER` token, bound to `NominatimProvider` (`src/geocoding/providers/nominatim.provider.ts`). It uses `fetch` with an identifying `User-Agent`, per-attempt timeout, overall deadline, bounded retries and queue, and an in-memory positive/empty cache (`GEOCODING_*` variables in `.env.example`). Geocoding is off when `NOMINATIM_SEARCH_URL` is empty. The public OSM endpoint additionally requires `NOMINATIM_ALLOW_PUBLIC=true`. Responses carry OpenStreetMap attribution.

## 6. API documentation (Swagger / OpenAPI)

- 12 module specifications in `docs/*.openapi.json` are merged by `scripts/build-team-openapi.cjs` into the checked-in team contract `docs/qaryati.openapi.json` (84 operations).
- `scripts/check-team-openapi-coverage.cjs` compares the contract with the registered controllers and fails on missing or extra operations.
- At startup `setupSwaggerUi` serves the UI at `/api/docs` and the JSON at `/api/docs/openapi.json` with local assets only. No controller decorators generate a second document.

## 7. Database and migrations

`AppModule` registers 8 TypeORM migrations and runs them at startup unless `DB_RUN_MIGRATIONS=false`. Six load SQL files `V1`–`V6` from `src/database/migrations/sql/`. `CreateAccessSessions1700000000002` and `AddAuditRequestIdIndex1700000000003` embed their SQL and reuse existing timestamps. TypeORM 1.1.1 accepts this: it checks duplicates by class name, sorts stably by timestamp and matches executed migrations by name. On an empty database the applied order is 000, 001, 002 (population review), 002 (access sessions), 003 (geography), 003 (audit request-id index), 004, 005. This was verified on 2026-11-27 (see [final integration fixes](final-integration-fixes.md)). Schema: [ERD](erd.md).

## 8. Containers

| Container | Image | Notes |
|---|---|---|
| `postgres` | `postgres:16` | Named volume `qaryati_postgres_data`, health check `pg_isready`, host port `${DB_PORT:-5433}`. `DB_PASSWORD` is required. |
| `api` | built from `Dockerfile` (node:24-bookworm-slim, multi-stage) | Runner contains `dist/`, `docs/` (Swagger needs `docs/qaryati.openapi.json`) and production dependencies. Compose sets `DB_HOST=postgres`, `DB_PORT=5432`, `DB_RUN_MIGRATIONS=true`, `PORT=3000`, everything else from `.env`. Starts after postgres is healthy. |

The frontend is not containerized.

## 9. Frontend

`frontend/` is a separate package (React 19, Vite 7, Tailwind 4, Playwright, axe). In development, Vite serves it on `127.0.0.1:5173`. For the integrated local installation, `npm run local:start` serves the built `frontend/dist` over HTTPS through `scripts/local-runtime/https.cjs`, which forwards `/api/*` to the backend and uses browser cookie authentication. See [frontend README](../frontend/README.md), [integration coverage](../frontend/INTEGRATION.md) and [local runtime](local-runtime.md).

## 10. Related decisions

[ADR index in the README](../README.md#architecture-decision-records). Layering: ADR 002. Migrations: ADR 001. Concurrency: ADR 003 and ADR 005. Authentication: ADR 009 to ADR 011 and [authentication architecture](authentication-architecture.md).
