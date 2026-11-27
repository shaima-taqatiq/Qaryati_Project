# Final integration fixes and open items

Team task 4 (documentation and final testing), branch `mohannd-docs` from `main` `f2aad0d` (includes PR #25 Docker, PR #26 team k6, PR #27 Swagger). Executed 2026-11-27 on Windows 11, Node 24.21.0, Docker 29.9.2, PostgreSQL 16 (Compose) and 18 (rollback runner).

Method: every Docker run used a separate, disposable Compose project (`docker compose -p qaryati_verify ...`, removed afterwards with `down -v`). No shared or developer database was written. Secrets were generated at runtime and never printed or stored.

## Summary

| ID | Issue | Owner | Status |
|---|---|---|---|
| [F1](#f1-lint-errors-in-test-scripts) | `npm run lint` fails (53 errors in test scripts) | Diala, Ahmad | Open |
| [F2](#f2-openapi-check-fails-on-windows-checkouts) | OpenAPI `--check` fails on Windows checkouts (CRLF) | Ahmad (PR #27) | Fixed by Mohannad |
| [F3](#f3-legacy-e2e-suite) | Legacy e2e suite: 10/10 suites fail | Ahmad, Shaima | Open |
| [F4](#f4-k6-cleanup-blocked-by-auth_session) | `p3-cleanup.sql` blocked by `auth_session` FK | Mohannad | Fixed by Mohannad |
| [F5](#f5-first-admin-in-docker) | No approved first-ADMIN procedure for Docker | Shaima, Diala | Open |
| [F6](#f6-p3-schema-suite-on-an-app-migrated-qaryati_test) | P3 schema suite fails on a `qaryati_test` migrated by the API | Mohannad | Fixed by Mohannad |
| [ADR](#adr-numbering) | Duplicate ADR numbers 004, 005, 006 | Diala, Mohannad | Fixed by Mohannad; ADR 005 contradiction fixed; ADR 001/011 items open (Diala) |
| [MIG](#migration-timestamps) | Duplicate migration timestamps …002 and …003 | Diala | Verified safe, not renamed; rule open |
| [DOCKER](#docker-upgrade-from-the-earlier-compose-file) | Old Compose data is not migrated | Shaima | Documented |
| [DOCS](#stale-documentation) | Stale statements in several documents | per row | README, `test-evidence-p3.md` and `performance-p3.md` fixed by Mohannad; rest open |
| [HYG](#repository-hygiene) | Ignore rules, Docker context, history scan | Team | Proposed |
| [PR](#pull-request-review) | Review status of merged PRs | Team | Needs `gh` (commands below) |

## F1 Lint errors in test scripts

- **Problem:** `npm run lint` exits 1: 53 errors, 102 warnings. There are no errors in `src/`.
- **Root cause:** `.oxlintrc.json` sets `typescript/no-floating-promises: error`, and `npm run lint` covers `test/`. The node:test files call `test(...)` at top level without `await`/`void`. All 53 errors are this rule.
- **Owner and files:**
  - Diala (51): `test/security/source-backup.test.cjs` (10), `report-output.test.cjs` (10), `auth-performance.test.cjs` (8), `local-runtime.test.cjs` (8), `database-profile.test.cjs` (6), `final-validation-tools.test.cjs` (5), `local-acl.test.cjs` (2), `local-runtime.integration.cjs` (1), `sensitive-cache.browser.cjs` (1).
  - Ahmad (2): `test/live/landmark-delete.cjs` (1), `test/live/landmark-put.cjs` (1).
- **Changed:** nothing (not in this task's scope).
- **Verified:** `npx oxlint --type-aware src/ test/` before and after the documentation changes. Same 53 errors, all `typescript(no-floating-promises)`.
- **Status:** open. **Suggested fix (pick one):**
  - prefix each top-level node:test call with `void` (`void test('...', ...)`); or
  - add an override to `.oxlintrc.json`: `"overrides": [{ "files": ["test/**/*.cjs"], "rules": { "typescript/no-floating-promises": "off" } }]`.

  Then fix the warnings opportunistically. A CI job running `npm run lint` would have caught this ([HYG](#repository-hygiene)).

## F2 OpenAPI check fails on Windows checkouts

- **Problem:** `node scripts/build-team-openapi.cjs --check` threw `Error: Generated team contract is stale`, and `node --test scripts/team-openapi.test.cjs` failed 1 of 17 ("the checked-in team artifact is reproducible").
- **Root cause:** not stale content. The committed blob of `docs/qaryati.openapi.json` uses LF and equals the generator output byte for byte. Git for Windows sets `core.autocrlf=true` and the repository had no `.gitattributes`, so the working copy was CRLF and the strict string compare failed on every Windows clone.
- **Owner:** Ahmad (PR #27).
- **Changed (Mohannad):**
  - new `.gitattributes` containing only `*.json text eol=lf`;
  - `docs/qaryati.openapi.json` converted CRLF to LF in the working tree only (content now identical to the committed blob, so Git shows no content diff for it).
- **Verified:** `build-team-openapi.cjs --check` exit 0; `team-openapi.test.cjs` 17/17.
- **Status:** fixed. **Teammates on Windows:** after pulling `.gitattributes`, delete `docs/qaryati.openapi.json` and restore it from Git once, so it is checked out with LF.

## F3 Legacy e2e suite

- **Problem:** `npm run test:e2e -- --runInBand` (run only against a disposable `qaryati_e2e_test` in the throwaway Compose project): 10/10 suites fail, 603 failed / 40 passed.
- **Root causes and owners:**

  | Suites | Exact error | Owner |
  |---|---|---|
  | `cultural-element`, `economic-activity`, `facility`, `geocoding`, `landmark`, `source` (602 tests) | `Nest can't resolve dependencies of the JwtAuthGuard (?, UsersService, Reflector, BrowserCookieService, BrowserAuthConfig, AccessSessionService). Please make sure that the argument AccessTokenService at index [0] is available in the RootTestModule module.` | Ahmad; caused by the guard's new dependencies (Diala, access sessions) |
  | `village`, `village-crud`, `village-names` | `QueryFailedError: update or delete on table "app_user" violates foreign key constraint "auth_session_user_id_fkey" on table "auth_session"` | Shaima |
  | `app.e2e-spec.ts` | `expected 200 "OK", got 401 "Unauthorized"` on `GET /` (expectation predates the global JWT guard) | Shaima |

- **Changed:** nothing.
- **Status:** open. **Suggested fix:**
  - **module suites:** instead of registering `JwtAuthGuard` with a hand-picked provider list, import the real `AuthModule` and override `AccessSessionService` (and `UsersService` where needed) with `sessionStub()` from `test/helpers/access-session.stub.ts`, as `test/security/auth-guards.spec.ts` and `test/security/audit-viewer.spec.ts` already do;
  - **village suites:** delete the fixture users' `auth_session` rows before deleting the users (same pattern as F4);
  - **`app.e2e-spec.ts`:** expect 401 without a token, or send a valid token.

  Also add an `assertSafeTestDatabase` check to `app.e2e-spec.ts`, which imports `AppModule` without one.

## F4 k6 cleanup blocked by auth_session

- **Problem:** `tests/performance/p3-cleanup.sql` failed with `ERROR: update or delete on table "app_user" violates foreign key constraint "auth_session_user_id_fkey"`. With `ON_ERROR_STOP` the whole cleanup rolled back and left 201 villages and the k6 user.
- **Root cause:** the script (2026-11-01) predates `auth_session` (`CreateAccessSessions1700000000002`, 2026-11-22). Every k6 login inserts a session, and `auth_session.user_id REFERENCES app_user(id)` has no `ON DELETE` rule. The 2026-11-27 team report shows cleanup as PASS because its runner deletes the whole temporary cluster; it never ran this script.
- **Owner:** Mohannad.
- **Changed (Mohannad):** `tests/performance/p3-cleanup.sql` deletes the k6 users' `auth_session` rows before deleting the users.
- **Verified** on `qaryati_test` in the throwaway Compose project:
  1. The benchmark API ran on port 3100 (connections only to `qaryati_test`, 8 migrations).
  2. `p3-seed.sql` returned `1|3|201|6030|25000|2010|201`.
  3. k6 viewer login returned 200 and left 1 session.
  4. `p3-cleanup.sql` exited 0 with `0|0|0`. Afterwards: k6 users, villages, sources, sessions, population and events all 0, migrations still 8.
  5. A second cleanup run was a no-op (exit 0).
- **Status:** fixed.

## F5 First admin in Docker

- **Problem:** a fresh Docker database has no users, and there is no documented, approved way to create the first ADMIN. `POST /api/v1/users` needs an ADMIN.
- **Root cause:** `npm run local:bootstrap-admin` and `src/users/bootstrap-initial-admin.ts` exist only for the local runtime's owned cluster (`scripts/local-runtime/runtime.cjs` verifies that cluster first). Docker (PR #25) added no equivalent. The README still said "there is no bootstrap command".
- **Owner:** Shaima (Docker) with Diala (bootstrap code).
- **Changed (Mohannad):** README documents the gap honestly ([First ADMIN account](../README.md#first-admin-account)).
- **Verified:** with a throwaway Compose stack, calling the compiled `dist/users/bootstrap-initial-admin.js` inside the `api` container created one ADMIN plus one `CREATE AppUser` audit row with a null actor. A second call was refused (`Initial administrator already exists`), and login and `GET /api/v1/users` returned 200. The stack was then deleted.
- **Status:** open. **Suggested fix:** an approved, documented operator command for Compose, for example an npm script that runs `docker compose exec api node <script>`. It should:
  - read username, email and a hidden password interactively;
  - check that the target is the Compose `postgres` service with all 8 migrations;
  - call `bootstrapInitialAdmin()` unchanged.

  Agree it before the README describes it as the official procedure.

## F6 P3 schema suite on an app-migrated qaryati_test

- **Problem:** `test/population/population-schema.int-spec.ts` fails 3 of 11 with `TypeORMError: No migration AddAuditRequestIdIndex1700000000003 was found in the source code` when `qaryati_test` was migrated by the API. That is the case after `performance-p3.md` step 3 or the k6 procedure.
- **Root cause:** `TEST_MIGRATIONS` in `test/population/helpers/test-database.ts` lists only the six P3-era migrations, while the API applies eight. `undoLastMigration()` then has to revert the auth migrations, which are not in the list.
- **Second cause found while fixing:** the suites reverted a fixed number of migrations (schema: 4 `undoLastMigration()` calls; history: 1 and 2). Two migrations share timestamps with P3 ones. A test database migrated before they existed (only the six P3-era migrations, like older local `qaryati_test` databases) gets them appended after V6, so a fixed count reverts the wrong migrations. With only the list extended, the history suite failed 2 of 17 on such a database.
- **Owner:** Mohannad.
- **Changed (Mohannad):**
  - `test/population/helpers/test-database.ts`:
    - `TEST_MIGRATIONS` now contains all eight migrations in the same order as `src/app.module.ts`.
    - New helper `undoMigrationsThrough(ds, name)` reverts the newest executed migrations until the named one is reverted (bounded; throws if it cannot).
  - `test/population/population-schema.int-spec.ts`:
    - the DOWN step uses `undoMigrationsThrough(ds, 'AddPopulationReviewColumns1700000000002')`;
    - the "applied once back at head" expectation lists all eight names, with `ORDER BY timestamp, id` so ties on the shared timestamps are deterministic.
  - `test/history/history.int-spec.ts`: the V6 and V5 down/up tests use `undoMigrationsThrough` for `AddHistoricalEventTimelineIndex1700000000005` and `AddHistoryUpdatedBy1700000000004`. Assertions unchanged.
- **Verified** (throwaway Compose PostgreSQL 16; all four suites in the documented order, schema suite last):

  | `qaryati_test` state | geography | history | population-workflow | population-schema | afterwards |
  |---|---|---|---|---|---|
  | fresh (empty database) | 17/17 | 17/17 | 14/14 | 11/11 | 8 migrations, 0 villages, 0 advisory locks |
  | migrated by the API (all 8, also after the full `performance-p3.md` procedure with seed, k6 smoke and cleanup) | 17/17 | 17/17 | 14/14 | 11/11 | same |
  | older database with only the six P3-era migrations | 17/17 | 17/17 | 14/14 | 11/11 | same; ledger now in `AppModule` order |

  `tsc` and lint report nothing for the changed files.
- **Status:** fixed.

## ADR numbering

- **Problem:** two members used 004, 005 and 006 independently.
- **Decision:** keep the P3 series 004–008 and renumber the authentication series to 009–011. The P3 numbers are cited in migration SQL headers (`V4`–`V6`), `src/` comments and integration-test names; editing migration files could also affect the local runtime's migration ledger check. The authentication ADRs were referenced only from documents and one validator script.

  | Old | New |
  |---|---|
  | `004-dual-authentication-transports.md` | `009-dual-authentication-transports.md` |
  | `005-browser-cookie-csrf-origin.md` | `010-browser-cookie-csrf-origin.md` |
  | `006-browser-session-lifecycle.md` | `011-browser-session-lifecycle.md` |

- **Changed (Mohannad):**
  - the three files renamed, titles updated, and a "Renumbered from ADR 00x" note added under Status (content otherwise unchanged);
  - references updated in `docs/authentication-architecture.md`, `docs/authentication-authorization-verification.md`, `docs/backend-delivery-manifest.md`, `docs/backend-validation-index.md`, `docs/diala-backend-contribution.md`, `scripts/validate-openapi.cjs` (its documentation link check) and `README.md`.

  No code or test referenced the authentication ADR numbers. ADR 006 to 008 supersession links are unchanged and correct.
- **Verified:** no remaining reference to the old auth paths or numbers (repository-wide search); `npm run validate:openapi` link check passes.
- **Decisions that contradict the code or other documents (open):**

  | Item | Contradiction | Owner |
  |---|---|---|
  | ADR 005 vs `docs/test-evidence-p3.md:39` | ADR 005 and the code (`PopulationVersionQueryDto`) require `?version=` on population DELETE (decision 19). The evidence said "the DELETE still succeeds (no expected version)". **Fixed by Mohannad:** the line now states that the queued DELETE with the old version gets `409` and the edit survives (workflow test `12b`), with a dated correction note. The local-only, untracked `P3_STATUS.md` still has the old wording. | Mohannad |
  | ADR 001 | Says "explicit SQL migration files", but `CreateAccessSessions1700000000002` and `AddAuditRequestIdIndex1700000000003` embed SQL in TypeScript (no V7/V8 files) and reuse timestamps ([MIG](#migration-timestamps)). | Diala |
  | ADR 011 | Superseded by `docs/access-session-management.md`, which is not an ADR. | Diala |

- **Missing ADRs (proposed, not written):**
  - stack choice NestJS + TypeORM + PostgreSQL (rationale exists in `docs/authentication-architecture.md#technology-choices-and-trade-offs`);
  - JWT Bearer authentication with the PostgreSQL access-session registry (would supersede 011);
  - Docker Compose packaging (two containers, startup migrations, named volume).

  Next free numbers: 012–014.

## Migration timestamps

- **Finding:** `1700000000002` (`AddPopulationReviewColumns`, `CreateAccessSessions`) and `1700000000003` (`AddGeographyIndexesAndVersion`, `AddAuditRequestIdIndex`) are used twice. Not renamed, as instructed.
- **Verified:**
  - TypeORM 1.1.1 `MigrationExecutor` checks duplicates by class name, sorts stably by timestamp and selects pending migrations by name.
  - On empty databases (Compose `qaryati` and `qaryati_test`) the API applied all 8, in the order 000, 001, 002 PopulationReview, 002 AccessSessions, 003 Geography, 003 AuditRequestId, 004, 005.
  - Ties keep the array order in `AppModule`.
- **Risk:** the order of tied migrations depends on the array order in `src/app.module.ts`. `migration:revert` reverts by execution id, not timestamp. F6 was a consequence (fixed: the P3 suites now revert by migration name).
- **Owner:** Diala (the two migrations); rule for the team.
- **Status:** safe today. **Suggested rule:** new migrations use a new, unique, increasing timestamp (for example the real creation time), and their SQL lives in `src/database/migrations/sql/V<n>__*.sql` (ADR 001).

## Docker upgrade from the earlier Compose file

- **Finding:**
  - The earlier Compose file created `qaryati-postgres` with an anonymous data volume. The current file declares a named volume, so old data is not migrated and the new setup starts empty.
  - The old container carries the same Compose project and service labels, so `docker compose up` from the same folder replaces it, and `docker compose down -v` deletes its anonymous volume.
- **Owner:** Shaima.
- **Changed (Mohannad):** README "Upgrading from the earlier Compose setup" (use another project name with `-p`, or `pg_dump` first). On this machine the old container and its volume were left untouched, as the backup.
- **Status:** documented.

## Stale documentation

| Document | Problem | Owner | Status |
|---|---|---|---|
| `README.md` | Listed Docker as pending, said there was no bootstrap command, linked the old ADR numbers, lacked an index | Mohannad | Rewritten |
| `docs/performance-p3.md` (procedure) | Used `docker exec qaryati-postgres` (old container), seeded before the API had created the tables, and expected 4 migrations. Its example `LABEL=smoke-raw-sql` would overwrite the committed `p3-read-smoke-raw-sql.json`. | Mohannad | **Fixed:** section "Procedure (current Docker setup)" uses `docker compose exec -T postgres` (with a `-p` note) and creates `qaryati_test` once. It starts the API before seeding, expects 8 migrations and explains the idle-pool result of the connection check. Example label `smoke-<date>`; historical run details kept. Executed exactly as written on 2026-11-27: `qaryati_test\|8\|0`, connections only to `qaryati_test`, seed `1\|3\|201\|6030\|25000\|2010\|201`, k6 smoke 32 requests / 0 failed / 60 of 60 checks, cleanup `0\|0\|0` with 8 migrations. |
| `docs/test-evidence-p3.md:39` | Population DELETE without expected version, see [ADR](#adr-numbering) | Mohannad | **Fixed** (dated correction) |
| `docs/diala-source-comment-inventory.md` | Describes `test/security/docker-isolation.test.cjs`, `scripts/docker-isolation.cjs`, `scripts/run-docker-isolated.cjs`, `docker/isolated-entrypoint.cjs`, none of which exist | Diala | Open |
| `docs/future-refactoring.md` §1 | "Replace temporary header-based authentication": JWT auth exists. The leftover constant `TEMP_AUTH_ENABLED` (`src/common/auth/auth.config.ts`) is unused in `src/`; only `test/setup-e2e.ts` sets it. | Team (original auth scaffold) | Open: remove the item and the dead constant |

## Repository hygiene

Scanned without Git commands: tracked paths were read from `.git/index` as a file, and every tracked file was searched for secrets, with values masked.

- **Secrets in tracked files:**
  - none found: no private keys, JWTs, cloud or API tokens;
  - every secret-like assignment is either runtime-generated (`crypto.randomBytes`) or read from the environment;
  - Postman environments contain only empty values, `{{variables}}` or deliberately invalid test strings.
  - The only literal was the README example `DB_PASSWORD=qaryati`, now a placeholder.
- **`.env`:** not tracked; ignored by `.gitignore` and `.dockerignore`. Only `.env.example` is tracked, and it contains placeholders only.
- **Large files:** no tracked file is above 1 MB (largest `docs/qaryati.openapi.json`, 0.55 MB). Tracked total about 6.8 MB; pack about 2.4 MB.
- **Local tool folders:**
  - `.claude/`, `CLAUDE.md`, `graphify-out/`, `P3_STATUS.md` and `REPO_REPORT.md` are not tracked. They are hidden only by this clone's `.git/info/exclude`, not by `.gitignore`.
  - `.postman/` and `postman/globals/` are untracked and not ignored (they contain no secrets).
  - `coverage/` and `dist/` are ignored.
- **Proposed `.gitignore` additions (team):** `.claude/`, `CLAUDE.md`, `graphify-out/`, `.postman/`, `postman/globals/`, `.playwright-mcp/`.
- **Proposed `.dockerignore` additions (Shaima):** `.claude`, `CLAUDE.md`, `graphify-out`, `.postman`, `.tmp`, `frontend`, `tests/performance/results`. These enter the builder stage through `COPY . .` (not the final image).
- **No CI:** there is no `.github/workflows/`. Proposed: a workflow running `npm ci`, `npx tsc --noEmit`, `npm test -- --runInBand`, `npm run lint` and the OpenAPI checks.
- **Git history scan (not performed here; run in Git Bash):**

  ```bash
  # files ever added that should never be committed
  git log --all --diff-filter=A --name-only --format= | sort -u | grep -E '(^|/)\.env($|\.)|\.(pem|key|p12|pfx)$|(^|/)(\.claude|graphify-out|coverage|dist|\.postman)/|CLAUDE\.md$' | grep -v '\.env\.example$'
  # secret-looking additions in any commit
  git log --all -p --format='commit %h %an %s' -G 'JWT_SECRET=[^R<]|PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.eyJ' | grep -E '^commit |^\+.*(JWT_SECRET=|PRIVATE KEY|eyJ)' | cut -c1-120
  # blobs larger than 1 MB in history
  git rev-list --objects --all | git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' | awk '$1=="blob" && $2>1000000' | sort -k2 -n
  ```

## Pull request review

PR data needs `gh`, which was not used in this task. Known merged PRs from the local history:

| PR | Branch | Merged |
|---|---|---|
| #22 | `ahmad/p4-cultural-elements` | 2026-11-23 |
| #23 | `ahmad/p4-external-api` | 2026-11-23 |
| #25 | `shaima-docker-integration` | 2026-11-27 |
| #26 | `feature/diala-team-performance` | 2026-11-27 |
| #27 | `ahmad/team-swagger` | 2026-11-27 |

Documents also refer to PR #19 (Diala's submitted backend commit). To list every PR and flag merged ones without an approving review:

```bash
gh pr list --state all --limit 200 --json number,title,author,state,reviewDecision --jq '.[] | [.number, .state, (.reviewDecision // "NONE"), .author.login, .title] | @tsv'
gh pr list --state merged --limit 200 --json number,title,reviews --jq '.[] | select([.reviews[] | select(.state == "APPROVED")] | length == 0) | "#\(.number) \(.title)"'
```

## Not run in this task

- **k6 team write scenario:** skipped because `k6 version` is not available on this machine. To run: install k6, set `QARYATI_TEST_K6` to its absolute path and `QARYATI_TEST_PG_BIN` to the PostgreSQL bin directory, then run `node frontend/scripts/run-team-write-isolated.cjs --allow-test-writes --k6` (5 VUs, 50 iterations, own temporary cluster).
- **Approval-gated suites:** `test:postman`, `test:chrome:opt-in`, `benchmark:auth:opt-in` and `test:local-runtime:opt-in` were not re-run; the evidence was committed by their owner ([validation index](backend-validation-index.md)).

## Final verification run

After all changes (2026-11-27):

| Check | Result | Evidence |
|---|---|---|
| `npx tsc --noEmit -p tsconfig.json` | PASS | exit 0 |
| `npm test -- --runInBand` | PASS | 73/73 suites, 1745/1745 tests |
| `npm run lint` | FAIL (F1, unchanged) | 53 errors (`no-floating-promises`, test scripts only), 102 warnings, 0 errors in `src/` |
| `build-team-openapi.cjs --check` | PASS | exit 0 (was failing, F2) |
| `check-team-openapi-coverage.cjs` | PASS | 84 implemented = 84 documented |
| `node --test scripts/team-openapi.test.cjs` | PASS | 17/17 (was 16/17, F2) |
| `swagger-ui.spec.ts` | PASS | 15/15 |
| `npm run build` + `npm run validate:openapi` | PASS | exit 0, documentation link check included |
| P3 integration (Compose PostgreSQL 16) | PASS | 59/59 on each of three `qaryati_test` states (fresh, migrated by the API, older six-migration database), see F6. Afterwards 8 migrations, 0 fixtures, 0 advisory locks. |
| `performance-p3.md` procedure, executed as written | PASS | see [stale documentation](#stale-documentation) |
| F4 seed, login, cleanup on `qaryati_test` | PASS | see F4 |
| Docker clean start (`-p qaryati_verify`) | PASS | postgres healthy, API started, 8 migrations from empty |
| First-ADMIN dry run (throwaway stack) | PASS | see F5 |

Earlier the same day (Phase 1, before the changes): `test:rollback` 175/175, `test:local-safety` 21/21, `report-output` 24/24, and the k6 read smoke via `grafana/k6:2.2.0` passed (32 requests, 0 failed, 60/60 checks, all thresholds). Swagger UI rendered 84 operations in 20 tags. The live `/api/docs/openapi.json` was identical to the checked-in contract.
