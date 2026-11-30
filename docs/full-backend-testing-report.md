# Full backend testing report

**PASS WITH WARNINGS · 29 November 2026.** All 3,466 executed Jest cases passed across 107 suites, plus 66 supplementary Node tests. No executed tests failed or were skipped on the final runs. The warnings concern a documentation conflict and verification scope.

## Environment and isolation

Windows, PowerShell, Node 26.13.1, npm 11.20.0, PostgreSQL 16.16. Worktree: `C:\Users\Ahmad\Documents\Qaryati_Backend_Testing`. The developer supplied branch `ahmad/full-backend-testing` and base `35d615f`. Repository freshness and clean status were not checked. No Git commands ran. The initial inventory found no node_modules. The project dependencies were restored from package-lock.json.

The approved runner initialized a new SCRAM-protected PostgreSQL cluster for each run on an ephemeral loopback port. Before creating databases it verified the server's actual data directory and database owner. The application E2E database, P3 integration database and rollback database were distinct. Only these disposable databases received the migrations for their respective test configurations. Credentials were generated per run. Every cluster was stopped and removed; the temporary PostgreSQL distribution and npm download cache were removed after verification. Docker was not started.

## Final executed results

| Configuration | Suites | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Default Jest with coverage | 92 | 2,585 | 0 | 0 |
| HTTP E2E | 10 | 647 | 0 | 0 |
| Population PostgreSQL | 2 | 25 | 0 | 0 |
| Geography PostgreSQL | 1 | 17 | 0 | 0 |
| History PostgreSQL | 1 | 17 | 0 | 0 |
| PostgreSQL rollback and security integration | 1 | 175 | 0 | 0 |
| **Jest total** | **107** | **3,466** | **0** | **0** |
| Supplementary Node tests (6 files) | — | 66 | 0 | 0 |

HTTP E2E breakdown: Facilities 162, Economic Activities 159, Landmarks 114, Cultural Elements 93, Sources 60 and Geocoding 17 use real Nest HTTP routing with fixture persistence. The three Village suites (22, 13 and 5) and application root (2) run against PostgreSQL with real login. Thus 42 of the 647 HTTP cases are database-backed. The 234 dedicated PostgreSQL integration cases are counted separately. No public geocoding provider was contacted.

Project-wide TypeScript checking and the Nest production build passed. The OpenAPI freshness check passed on the Windows checkout. Controller coverage returned 84 implemented, 84 matched, 0 missing, 0 extra.

## Regressions investigated and files changed

- **Feature HTTP authentication.** The six database-free suites initially reported 602 failures before endpoint assertions. Five could not resolve AccessTokenService; Geocoding first failed to resolve VillageService's AuditService. The known 59 Source and 92 Cultural Elements cases were reproduced here. The fixtures registered the current guard with legacy JWT wiring and signed incomplete claims; several used a role as the token subject. After dependency injection was fixed, passing an unbound request-ID middleware method caused HTTP 500s even on requests without tokens.
- Added `test/bearer.fixture.ts`. Tokens are signed using a per-module test key, a numeric-string subject, UUID jti and bounded expiry. The production token verifier, active-session service, JWT guard and roles guard run. Only the session database query is backed by an in-memory fixture matching session ID, subject, transport and expiration. A revoked-session HTTP test verifies rejection before business reads.
- Updated `test/source.e2e-spec.ts`, `test/cultural-element.e2e-spec.ts`, `test/landmark.e2e-spec.ts`, `test/economic-activity.e2e-spec.ts`, `test/facility.e2e-spec.ts` and `test/geocoding.e2e-spec.ts` for those fixtures and middleware binding. Geocoding's read-only fixture supplies its audit dependency and retains the no-write assertions.
- **Request tracing.** After middleware binding, 590 of 603 feature HTTP cases passed. All 13 remaining failures expected oversized request IDs to reject the write. The merged security policy explicitly requires generating a UUID v4 and correlating it with the response, error envelope and audit entry. Tests now check that behavior on valid and invalid requests, while retaining checks that invalid business input causes no write. See [backend security validation](backend-security-validation.md).
- **Database suite setup and expectations.** The first full E2E run was 0/643. The runner's first E2E database name failed the existing Village safety check before 40 cases could run. The runner now creates a dedicated name ending in `_test`. The original root test expected anonymous HTTP 200; the root is protected by the global guard. Updated `test/app.e2e-spec.ts` to check both anonymous 401 and the original 200 greeting using a real viewer login. Updated `test/village-names.e2e-spec.ts` to pass the created record's version to both DELETE permission tests. Updated `test/village-auth.fixture.ts` to remove fixture-owned sessions and audit rows before their users, in one transaction. Previously assertions could pass and teardown still failed on foreign keys.
- **Unit fixture typing and coverage.** Updated `src/village/services/name-origins/name-origin.service.spec.ts`. Four heterogeneous repository maps previously failed TypeScript inference. They now use the existing mock-manager signature. A new missing-source update test checks that the service rejects before update or audit. A transient type error in the new bearer test adapter was corrected before the final build.
- **OpenAPI testing.** Updated `scripts/build-team-openapi.cjs` (check mode only) and `scripts/team-openapi.test.cjs`. Windows checkout conversion introduced 17,698 CRLF pairs. The generated content was otherwise identical. The checker accepts an exact LF artifact or its exact uniform CRLF equivalent. Generation is unchanged. Tests reject mixed endings and content drift and still compare successive generated outputs byte for byte.
- Added `test/live/backend-regression.cjs` for repeatable, identity-checked PostgreSQL runs and this report at `docs/full-backend-testing-report.md`. No production controllers, services, guards, DTOs, migrations or schemas changed. No test was deleted, disabled or marked skipped. Superseded expectations were replaced with assertions against the current contracts.

## Coverage and limitations

The default Jest coverage run measured **90.07% lines** (3,803/4,222), **89.62% statements** (4,110/4,586), **86.36% functions** (678/785) and **83.60% branches** (2,550/3,050). HTTP and PostgreSQL runs are separate and are not merged into those percentages. Local artifacts include `coverage/coverage-summary.json`, `coverage/lcov-report/index.html` and per-configuration Jest JSON under `.tmp/`.

NameOriginService improved from 76.92% to 80% line coverage and from 64.28% to 67.85% branch coverage; list/filter and update branches deserve further attention. AuthController reached 100% lines but 72.22% branches. JwtAuthGuard reached 95.91% lines and 88.23% branches. Branch metrics include generated decorator code and do not by themselves establish a defect.

The team should reconcile older feature documentation promising HTTP 400 for oversized trace IDs with the current security policy. Two standalone Node files, `test/security/source-backup.test.cjs` and `test/security/local-runtime.test.cjs`, exercise Git commands directly or through baseline verification and were excluded from this no-Git run. They are outside the configured Jest suite. Opt-in browser, load, Postman and deployment workflows were not included. No production database or external production service was used.

## Commands and evidence

From the testing worktree, the following are the verification commands. Repeated runs used the same commands; console-only output filters are omitted.

```powershell
npm ci --no-audit --no-fund --cache .tmp/npm-cache --logs-max=0
npm install --prefix .tmp/pg-tools --ignore-scripts --no-audit --no-fund --no-package-lock --cache .tmp/npm-cache --logs-max=0 @embedded-postgres/windows-x64@16.16.0-beta.19

node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --cacheDirectory .tmp/jest-cache --json --outputFile .tmp/unit.json
node --experimental-vm-modules node_modules/jest/bin/jest.js --config test/jest-e2e.json --runInBand --cacheDirectory .tmp/jest-cache --testPathIgnorePatterns "village|app.e2e" --json --outputFile .tmp/baseline-http.json
# The intermediate feature rerun used the same command with .tmp/bound-http.json.
$env:QARYATI_TEST_PG_BIN=(Resolve-Path '.tmp/pg-tools/node_modules/@embedded-postgres/windows-x64/native/bin').Path
node test/live/backend-regression.cjs e2e population geography history rollback

node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --cacheDirectory .tmp/jest-cache --coverage --coverageReporters=json-summary --coverageReporters=lcov --json --outputFile .tmp/unit-covered.json
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
node scripts/build-team-openapi.cjs --check
node scripts/check-team-openapi-coverage.cjs

$env:TEMP=(Resolve-Path .tmp).Path
$env:TMP=$env:TEMP
[void][IO.Directory]::CreateDirectory((Join-Path $env:TEMP 'validation'))
node --test scripts/team-openapi.test.cjs test/security/auth-performance.test.cjs test/security/database-profile.test.cjs test/security/final-validation-tools.test.cjs test/security/local-acl.test.cjs test/security/report-output.test.cjs
```

The runner invokes the installed Jest binary with `--experimental-vm-modules --config test/jest-<name>.json --runInBand`, a worktree-local cache and `--json --outputFile .tmp/backend-<name>.json` for each of its five configurations. Its environment settings and cleanup are defined in the runner. The plain default Jest baseline passed 2,584/2,584 before adding the new unit case. Final totals above count each configuration once.
