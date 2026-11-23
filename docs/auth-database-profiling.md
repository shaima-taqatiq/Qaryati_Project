# Authentication, Users and Audit Database Profiling

> **Local implementation update — 2026-11-21:** The approved non-unique Request ID index now has a new reversible migration, entity metadata and isolated UP/DOWN regression coverage. It is **not applied to the existing project database** and awaits team integration/deployment approval. The original measurements below remain historical evidence; see [Local implementation and migration validation](#local-implementation-and-migration-validation).

## Assessment and stopping point

Assessment date: 2026-11-21. No production code, schema, index or migration was changed. The measured indexed authentication/session paths do not justify optimization. A non-unique Audit request_id index is a conditional, evidence-backed candidate at 100,000 events; actor filtering is secondary. Neither is implemented or mandatory for delivery without an agreed workload/SLO. The earlier concurrency-latency increase cannot be attributed to PostgreSQL from this sequential component profile.

**STOP: approve any proposed index/migration separately before implementation.**

## Evidence, environment and isolation

The final raw profile (local-only evidence: `.tmp/validation/auth-db-profile-ad4b2d7c-0074-496f-986f-3d05c1c60e5a/results.json`; not included in a fresh clone) covers 2026-11-21T16:06:58.737Z to 2026-11-21T16:07:19.280Z UTC. It records PASS, two independently verified disposable databases, unchanged implementation inputs and successful cleanup. Reports are ignored local artifacts, absent from a fresh clone; no runtime credentials, JWTs, password hashes, emails, SQL parameter values or raw exception data are published.

The [reproducible profiling runner](../scripts/profile-auth-database.cjs) creates a new loopback-only PostgreSQL cluster. It verifies data_directory before CREATE DATABASE, then current_database/data_directory before existing migrations. It accepts no external database/URL target and never selects the existing qaryati database. Two fresh databases avoid truncating other tables between scales. Only existing migrations establish the disposable baseline; no candidate index or extension is created. Direct trusted service calls capture SQL; this is not an HTTP authentication/load test and no application server starts.

Environment: v24.21.0, Windows x64, Intel(R) Core(TM) i7-10750H CPU @ 2.60GHz, 12 available logical CPUs and 15.83 GiB physical memory; PostgreSQL 17.2 on x86_64-windows, compiled by msvc-19.42.34435, 64-bit. shared_buffers=128MB, work_mem=4MB, fsync=on, synchronous_commit=on. initdb uses UTF-8 and locale C. The profiling TypeORM pool is bounded at four connections, with a separate sequential pg client for session round trips. Production configuration is unchanged.

| Population | Users  | Sessions at profiling start | Audit records |
| ---------- | ------ | --------------------------- | ------------- |
| Small      | 1,000  | 11,002                      | 10,000        |
| Larger     | 10,000 | 101,002                     | 100,000       |

User/Audit timestamps span 30 days. There are three enabled ADMINs, mixed other roles and approximately 10% disabled accounts. Ordinary users have two active, two expired-unrevoked and six expired-revoked baseline sessions; a hot account has 1,000 extra historical sessions, 20 unrevoked. Two additional rows come from actual registry/login calls. Seeded sessions use integer-second expiry and exactly 900-second lifetimes: both datasets verified zero violations. These are synthetic scaling/retention assumptions, not production distributions. ASCII fixture search is not multilingual/cold-storage certification.

An exploratory run (local-only evidence: `.tmp/validation/auth-db-profile-dfce7006-8019-44d1-9da4-db5f31b36ad3/results.json`; not included in a fresh clone) used schema-valid but less representative session lifetimes/precision. A policy-shaped intermediate run (local-only evidence: `.tmp/validation/auth-db-profile-4f42c088-1cef-471a-b2a6-3d6465105836/results.json`; not included in a fresh clone) preceded final isolation-report/waiter-cleanup refinements. Both remain unchanged. This report uses the final run; those iterations are not before/after optimization evidence.

## Profiling methodology

A non-printing test TypeORM logger captures the exact SQL/parameters from compiled production service calls. Values stay in memory for replay. Each distinct statement/binding profile receives two discarded warm-up EXPLAINs and ten measured EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) executions. There are 41 profiles per dataset: 82 profiles, 820 measured EXPLAINs and 164 warm-ups. Matching statements/bindings reuse plan evidence rather than inflate measurement counts.

Every replay executes under READ COMMITTED in a transaction rolled back afterwards, with a 10-second statement and 5-second lock limit. Actual mutator calls used for capture are restored to logical fixture state before replay. Rollback does not undo sequence advancement, WAL or MVCC/dead-tuple effects. These are individual-statement profiles, not sustained write throughput. Execution timings exclude BEGIN/COMMIT, commit durability, pool acquisition, Argon2, JWT crypto, HTTP and serialization. Single captureWallMs values are diagnostic, not statistical endpoint latency.

Plan structure, index names, row counts, timings and buffers are retained; Index Cond, Filter, Output and binding values are omitted for privacy. Values below are median/p95 server execution milliseconds over ten samples, nearest rank; p95 is effectively the maximum of this small sample. Shared hit/read block counters are from the final representative plan, not aggregate I/O over all samples. Warm cache, fixed case ordering and ambient shared-host load limit causal conclusions.

## Actual queries, indexes and transaction boundaries

| Responsibility                        | Source                                                                                                    | Actual SQL behavior                                                                                                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Credential lookup / login             | [AuthService](../src/auth/auth.service.ts), [UsersService](../src/users/users.service.ts)                 | Equality on normalized email; Argon2 outside the transaction; locked account reread and registry INSERT before successful issuance.                                                                 |
| Current role/status                   | [JwtAuthGuard](../src/common/auth/jwt-auth.guard.ts), [RolesGuard](../src/common/auth/roles.guard.ts)     | Session validation then current user-ID SELECT. RolesGuard uses that DB role without another query.                                                                                                 |
| Session create/revoke                 | [AccessSessionService](../src/auth/sessions/access-session.service.ts)                                    | Account lock then INSERT; current logout is a conditional UPDATE; logout-all locks account before updating its unrevoked sessions.                                                                  |
| User listing / filtering              | UsersService.findAll/findPaginated                                                                        | Safe text-ID projection, bound filters, allowlisted order, numeric tie-breaker and exact-count metadata; legacy Array remains unbounded.                                                            |
| Role/status mutations                 | UsersService.updateRole/updateStatus                                                                      | Advisory transaction lock -> target row lock -> state/remaining-admin checks -> update -> awaited Audit. Disable includes registry revocation in that transaction.                                  |
| Audit inspection/write                | [AuditReaderService](../src/audit/audit-reader.service.ts), [AuditService](../src/audit/audit.service.ts) | Exact COUNT plus safe paginated projection; INSERT through the caller EntityManager with safe metadata.                                                                                             |
| User creation, source inspection only | UsersService.createUser                                                                                   | Duplicate username/email OR lookup, INSERT RETURNING text ID, safe reload, atomic Audit; password hashing precedes the transaction. The whole create-user operation was not separately benchmarked. |

[Original migration](../src/database/migrations/sql/V1__create_tables.sql), [session migration](../src/database/migrations/1700000000002-CreateAccessSessions.ts), [AppUser](../src/users/entities/app-user.entity.ts), [AccessSession](../src/auth/sessions/entities/access-session.entity.ts) and [AuditLog](../src/audit/entities/audit-log.entity.ts) were compared with actual pg_indexes output:

| Table        | Existing indexes                            | Interpretation                                                                                 |
| ------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| app_user     | PK(id), unique username, unique email       | No timestamp-order, role/enabled or contains-search index. Absence alone is not justification. |
| auth_session | PK(id), user_id, expires_at                 | Existing point/per-user access paths; no measured need for another composite.                  |
| audit_log    | PK(id), (entity_type,entity_id), created_at | No actor user_id or request_id index; selective filters were profiled.                         |

ID casts occur in SELECT projections, preserving BIGINT precision without defeating the numeric WHERE/index predicates. The private SQL catalog retains exact templates, never parameter values.

### Query-count and N+1 review

| Service operation     | Total statements small / larger | SELECT/INSERT/UPDATE small / larger |
| --------------------- | ------------------------------- | ----------------------------------- |
| emailPresent          | 1 / 1                           | 1 / 1                               |
| currentUserAndRbac    | 1 / 1                           | 1 / 1                               |
| sessionValidation     | 1 / 1                           | 1 / 1                               |
| legacyUsersList       | 1 / 1                           | 1 / 1                               |
| usersPageDefault      | 2 / 2                           | 2 / 2                               |
| usersPageContainsRare | 1 / 1                           | 1 / 1                               |
| auditPageDefault      | 2 / 2                           | 2 / 2                               |
| auditByRequestId      | 2 / 2                           | 2 / 2                               |
| fullLoginSql          | 6 / 6                           | 3 / 3                               |
| sessionCreation       | 5 / 5                           | 2 / 2                               |
| logoutAllNormal       | 5 / 5                           | 2 / 2                               |
| roleUpdateOrdinary    | 7 / 7                           | 4 / 4                               |
| roleUpdateAdmin       | 8 / 8                           | 5 / 5                               |
| disableUser           | 8 / 8                           | 5 / 5                               |
| auditRecord           | 3 / 3                           | 1 / 1                               |

Role/status SELECT counts include the advisory-lock SELECT; other statements are transaction control. No N+1 pattern was found: SQL counts do not grow per returned row. TypeORM omitted a separate COUNT for the first-page search with fewer than size matches; other exact totals are contractual. The locked login reread prevents disable/role races and is not a redundant lookup to remove. A protected self-user read may repeat the current-user lookup in its controller, but this is fixed work, not N+1; no endpoint-level gain was measured for reusing that result.

## Measured plans

### Authentication/session point paths

| Statement          | Small median / p95 (ms) | Larger median / p95 (ms) | Larger plan                                   | Shared hits / reads |
| ------------------ | ----------------------- | ------------------------ | --------------------------------------------- | ------------------- |
| emailPresent       | 0.014 / 0.017           | 0.013 / 0.021            | Index Scan [app_user_email_key]               | 3 / 0               |
| currentUserAndRbac | 0.013 / 0.033           | 0.012 / 0.018            | Index Scan [app_user_pkey]                    | 3 / 0               |
| sessionValidation  | 0.013 / 0.019           | 0.014 / 0.019            | Index Scan [auth_session_pkey]                | 4 / 0               |
| revokeCurrent      | 0.043 / 0.100           | 0.049 / 0.063            | ModifyTable -> Index Scan [auth_session_pkey] | 7 / 0               |
| auditRecord        | 0.055 / 0.066           | 0.055 / 0.068            | ModifyTable -> Result                         | 8 / 0               |

The larger population's per-user revocation UPDATE used idx_auth_session_user: ordinary-account median 0.066 ms; hot-history median 0.251 ms. The latter filtered 986 revoked rows and matched 24 unrevoked rows. Existing logout-all includes expired-unrevoked rows; no retention or predicate change was made. Session insertion and account locking were also small individual statements.

### Users pagination, sorting and filtering

| Statement                    | Small median (ms) | Larger median / p95 (ms) | Larger plan; hits/reads                  |
| ---------------------------- | ----------------- | ------------------------ | ---------------------------------------- |
| Legacy full list             | 0.405             | 4.692 / 5.035            | Sort -> Seq Scan; 244/0                  |
| Default page data            | 0.347             | 3.553 / 4.186            | Limit -> Sort -> Seq Scan; 244/0         |
| Exact users COUNT            | 0.101             | 0.950 / 1.025            | Aggregate -> Seq Scan; 244/0             |
| Explicit id-sorted page data | 0.020             | 0.017 / 0.021            | Limit -> Index Scan [app_user_pkey]; 3/0 |
| Deep default-sort offset     | 0.438             | 4.562 / 5.308            | Limit -> Sort -> Seq Scan; 244/0         |
| Rare contains search         | 0.480             | 4.601 / 5.962            | Limit -> Sort -> Seq Scan; 244/0         |

Default timestamp ordering and leading-wildcard ILIKE scan/sort grow with population. Explicit id ordering uses the existing PK, but replacing the default would change semantics. Legacy full-list transfer/hydration/serialization costs are not in EXPLAIN. Use the existing paginated API when appropriate; never silently cap the legacy Array response. No search extension or index is justified solely by a 10,000-user synthetic test.

### Audit filtering and exact counts

| Statement              | Small median (ms) | Larger median / p95 (ms) | Larger plan; rows filtered                                     | Shared hits / reads |
| ---------------------- | ----------------- | ------------------------ | -------------------------------------------------------------- | ------------------- |
| Unfiltered exact COUNT | 0.885             | 8.848 / 9.635            | Aggregate -> Seq Scan; 0                                       | 1539 / 0            |
| Newest page data       | 0.030             | 0.030 / 0.034            | Limit -> Incremental Sort -> Index Scan [idx_audit_created]; 0 | 3 / 0               |
| Actor COUNT            | 0.544             | 5.937 / 6.533            | Aggregate -> Seq Scan; 99990                                   | 1539 / 0            |
| Actor page             | 0.589             | 5.750 / 6.431            | Limit -> Sort -> Seq Scan; 99990                               | 1539 / 0            |
| Request ID COUNT       | 0.909             | 9.706 / 11.421           | Aggregate -> Seq Scan; 99999                                   | 1539 / 0            |
| Request ID page        | 0.935             | 9.680 / 10.520           | Limit -> Sort -> Seq Scan; 99999                               | 1539 / 0            |
| Entity COUNT           | 0.022             | 0.019 / 0.025            | Aggregate -> Index Only Scan [idx_audit_entity]; 0             | 12 / 0              |
| Entity page            | 0.028             | 0.030 / 0.068            | Limit -> Sort -> Index Scan [idx_audit_entity]; 0              | 12 / 0              |
| Last-day COUNT         | 0.074             | 0.585 / 0.619            | Aggregate -> Index Only Scan [idx_audit_created]; 0            | 63 / 0              |

Request ID matches one row but each COUNT/data statement filters 99,999 rows. Actor filtering matches ten and filters 99,990. These are measured selective access-path gaps; entity filtering uses its existing index. Unfiltered exact COUNT must consider all rows, so its scan is not automatically a defect; a request_id index will not fix that default count. A date filter already uses idx_audit_created when the requested range is selective, but narrowing a range changes the result and is not a transparent optimization. All displayed plans were warm buffer hits, not proof of a disk-I/O bottleneck.

### Transaction contention

Both scales observed two independent waiting transactions: transactionid and advisory Lock waits. A test-held target-row lock made the first real role mutation hold LAST_ACTIVE_ADMIN_LOCK_KEY; a different-target change then waited behind it. Both committed after release. The gate is released immediately after observation, without arbitrary sleeps.

The larger scenario took 272.542 ms until both waiters were observed and 282.496 ms overall. This includes connection setup, observation and the artificial gate: it is **not** typical production lock latency. Broad serialization is confirmed, but its production frequency/impact is not. Keep the current correctness protocol and lock order; do not narrow/remove it to manufacture a performance gain.

## Comparison with prior benchmark

The [earlier report](authentication-performance.md) measured HTTP paths at 1,001 users, and a separate plain session query at 10,005 sessions. The profiler validates the same normalized production session SELECT. Its separate sequential pg-client probe uses the same 20 discarded warm-ups / 100 measured plain queries:

- Small plain-query p50/p95/p99: 0.366/0.498/0.560 ms.
- Larger plain-query p50/p95/p99: 0.311/0.496/0.572 ms.

The prior plain-query p95 was approximately 0.372 ms. Different retention distribution, cardinality, cache order and host load prevent causal before/after claims. No production SQL/index changed. Do not subtract SQL timings from the old HTTP p95, sum individual statement p95s into an endpoint percentile, or attribute C4-to-C8 latency to PostgreSQL. HTTP, Argon2/JWT CPU, serialization, logging sinks and pool queueing under load were not profiled here.

## Ranked recommendations

| Priority       | Evidence                                                                                    | Minimal proposal                                                                            | Decision / trade-offs                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 conditional | Request ID COUNT and page each scan 100,000 rows for one match; medians 9.706 and 9.680 ms. | Review one non-unique B-tree on audit_log(request_id).                                      | Strongest targeted candidate if 100,000-event history and incident-correlation lookup are realistic. Post-index speedup is unmeasured; extra storage and write maintenance affect atomic Audit operations. Approval required. |
| P2 conditional | Actor COUNT/page medians 5.937/5.750 ms for ten matches.                                    | Consider a minimal user_id index only if actor filters are common.                          | Do not add alongside the first automatically; validate usage and write overhead first. Wider composites need evidence.                                                                                                        |
| P2 optional    | Default user page sorts 10,000 rows; data query median 3.553 ms.                            | A created_at DESC, id DESC index could be studied later.                                    | No SLO violation or need at small project volumes established. Count remains; default sorting must stay unchanged.                                                                                                            |
| Keep           | Email, current-user, session validation and normal revocation are indexed and small.        | Keep current SQL/security checks/indexes.                                                   | No meaningful optimization justified on these measured critical paths.                                                                                                                                                        |
| Avoid now      | Advisory serialization, contains search and exact totals.                                   | No lock rewrite, speculative extension, approximate count or positive authentication cache. | Correctness, API semantics and revocation freshness outweigh unproven gains.                                                                                                                                                  |

### Request-id index proposal: not implemented

If separately approved, the minimal change would affect:

- A **new** migration in src/database/migrations creating non-unique idx_audit_request_id on audit_log(request_id), with down dropping only that index. No historical migration changes.
- [AuditLog entity](../src/audit/entities/audit-log.entity.ts): matching @Index metadata, no payload/permission change.
- [AppModule migration registration](../src/app.module.ts): register only after team review. Startup auto-runs migrations; do not point such a build at an existing database before approval.
- Focused isolated regression and a new same-fixture before/after profile. Preserve these baseline reports.

Non-unique is essential: Request ID is correlation, not an idempotency key; duplicate values may be legitimate. A unique constraint could break valid business mutations. Expected benefit is selective index access instead of broad scanning for request-ID predicates. No numeric gain is promised without actually measuring the approved index. It does not improve unfiltered counts or every Audit filter.

A normal CREATE INDEX fits existing transactional migrations but may block writes while built, requiring a reviewed maintenance window. Online CONCURRENTLY is not an automatic choice: the installed TypeORM MigrationExecutor defaults to transaction=all and AppModule has no override. That requires a separate transaction/deployment decision, not a silent shared-config change. Down removes the index without modifying rows/sessions; performance reverts. No candidate DDL was executed.

Acceptance: migration up/down preserves data; index is non-unique and repeated Request IDs still return all matching records; preserve exact IDs, filters, ordering, pagination, safe metadata and READ ONLY inspection. Repeat both datasets without changing fixtures, and measure Audit INSERT plus complete role/status transactions as well as selective reads. Run current Jest/PostgreSQL regressions, including DB-backed RBAC, last-admin concurrency, disable/revoke and Audit rollback.

## Reproduction, validation and limitations

```powershell
# Existing dependencies/build and PostgreSQL 17 binaries must already be available.
node scripts/profile-auth-database.cjs --preflight-only
node --test test/security/database-profile.test.cjs
node scripts/profile-auth-database.cjs --allow-test-writes
```

The optional QARYATI_TEST_PG_BIN is an absolute installed-binary path, never a database target. Preflight starts no infrastructure. No dependency/extension is installed. Each real run creates a unique ignored directory. The runner reuses existing percentile/SQL-source helpers without modifying or rerunning the authentication load benchmark.

Six tool tests passed: consent/target restrictions, recursive plan redaction, parameter exclusion, retention of useful row/buffer metrics, and SQL normalization. Syntax, formatting and local links were checked. Production build, full security regression, Chrome/Newman and load benchmarks were not rerun for this profiling-only change. No production capacity, cold-storage, cross-instance or rollback-security certification is inferred.

The final run stopped PostgreSQL, removed its owned temporary resources and verified private files plus implementation/build/package fingerprints unchanged. Abrupt force termination may still prevent normal cleanup; never delete arbitrary leftover directories. The prior security and benchmark evidence remain unchanged.

## Exact files changed

Added only:

- [scripts/profile-auth-database.cjs](../scripts/profile-auth-database.cjs)
- [test/security/database-profile.test.cjs](../test/security/database-profile.test.cjs)
- This report.

No existing application file, test suite, dependency manifest, spreadsheet, historical migration/evidence or Git state was modified. Stop here for review of the conditional index proposal.

## Selected exact parameterized SQL

Full source sequences, parameter types and sanitized plan trees are in the raw report. These templates are captured from real service methods; values are never included.

**Credential lookup** (plan 0)

```sql
SELECT "user"."id" AS "user_id", "user"."username" AS "user_username", "user"."email" AS "user_email", "user"."role" AS "user_role", "user"."enabled" AS "user_enabled", "user"."created_at" AS "user_created_at", "user"."password_hash" AS "user_password_hash", "user"."id"::text AS "user_id" FROM "app_user" "user" WHERE "user"."email" = $1
```

**Current account / RBAC** (plan 2)

```sql
SELECT "user"."id" AS "user_id", "user"."username" AS "user_username", "user"."email" AS "user_email", "user"."role" AS "user_role", "user"."enabled" AS "user_enabled", "user"."created_at" AS "user_created_at", "user"."id"::text AS "user_id" FROM "app_user" "user" WHERE "user"."id" = $1
```

**Session validation** (plan 3)

```sql
SELECT 1 FROM auth_session WHERE id=$1::uuid AND user_id=$2::bigint AND transport=$3 AND revoked_at IS NULL AND expires_at > clock_timestamp() AND expires_at=to_timestamp($4)
```

**Account lock before issuance** (plan 23)

```sql
SELECT id::text AS id, username, email, role, enabled, created_at AS "createdAt" FROM app_user WHERE id = $1::bigint FOR UPDATE
```

**Registry insertion** (plan 25)

```sql
INSERT INTO auth_session(id,user_id,transport,expires_at) VALUES($1::uuid,$2::bigint,$3,to_timestamp($4))
```

**Current-session revocation** (plan 26)

```sql
UPDATE auth_session SET revoked_at=clock_timestamp() WHERE id=$1::uuid AND user_id=$2::bigint AND transport=$3 AND revoked_at IS NULL
```

**All-session revocation** (plan 28)

```sql
UPDATE auth_session SET revoked_at=clock_timestamp() WHERE user_id=$1::bigint AND revoked_at IS NULL
```

**Default user page** (plan 5)

```sql
SELECT "user"."id" AS "user_id", "user"."username" AS "user_username", "user"."email" AS "user_email", "user"."role" AS "user_role", "user"."enabled" AS "user_enabled", "user"."created_at" AS "user_created_at", "user"."id"::text AS "user_id" FROM "app_user" "user" ORDER BY "user"."created_at" DESC, "user"."id" DESC LIMIT 20 OFFSET 0
```

**Request ID COUNT** (plan 17)

```sql
SELECT COUNT(1) AS "cnt" FROM "audit_log" "audit" WHERE "audit"."request_id" = $1
```

**Request ID page** (plan 18)

```sql
SELECT audit.id::text AS "id", audit.user_id::text AS "userId", "audit"."entity_type" AS "entityType", audit.entity_id::text AS "entityId", "audit"."action" AS "action", "audit"."old_value" AS "oldValue", "audit"."new_value" AS "newValue", "audit"."request_id" AS "requestId", "audit"."created_at" AS "createdAt" FROM "audit_log" "audit" WHERE "audit"."request_id" = $1 ORDER BY "audit"."created_at" DESC, "audit"."id" DESC LIMIT 20 OFFSET 0
```

**Transactional Audit insertion** (plan 40)

```sql
INSERT INTO "audit_log"("user_id", "entity_type", "entity_id", "action", "old_value", "new_value", "request_id", "created_at") VALUES ($1, $2, $3, $4, $5, $6, $7, DEFAULT) RETURNING "id", "created_at"
```

## Local implementation and migration validation

The separately approved [before/after experiment](audit-request-id-index-experiment.md) supported a non-unique B-tree on request_id. The local project now contains:

- [AddAuditRequestIdIndex1700000000003](../src/database/migrations/1700000000003-AddAuditRequestIdIndex.ts): UP creates `idx_audit_request_id ON audit_log(request_id)`; DOWN drops only that index. No UNIQUE, IF NOT EXISTS, schema column changes or historical migration edits. A naming conflict fails for investigation.
- [AuditLog](../src/audit/entities/audit-log.entity.ts): matching named index metadata on requestId. synchronize remains false.
- [AppModule](../src/app.module.ts): imports and registers the new migration after existing migrations. No business-module wiring or behavior changes.
- [Isolated PostgreSQL regressions](../test/integration/postgres-rollback.integration-spec.ts): registers the new migration and adds two focused tests. They inspect a valid non-unique B-tree and migration ledger, exercise real TypeORM DOWN/UP, preserve all Audit row contents and other indexes, allow duplicate/null correlation IDs, compare filtered paginated responses, preserve tied-timestamp deterministic sorting, empty results and adjacent exact BIGINT strings.

### Current execution evidence

Evidence date: 2026-11-21. New reports are in a unique ignored directory; earlier benchmark and experiment reports are unchanged.

| Executed command                                              | Current result                                                              | Evidence                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm.cmd run build                                             | PASS; TypeScript production build only, no application startup              | build.log (local-only evidence: `.tmp/validation/audit-request-index-implementation-40d13031-6ec3-48af-9d93-41b87a8c53a5/build.log`; not included in a fresh clone)       |
| npm.cmd test -- --runInBand --json --outputFile=.../jest.json | 836 passed, 44 suites, 0 failures/skips                                     | jest.json (local-only evidence: `.tmp/validation/audit-request-index-implementation-40d13031-6ec3-48af-9d93-41b87a8c53a5/jest.json`; not included in a fresh clone)       |
| npm.cmd run test:rollback                                     | 175 passed, 1 suite, 0 failures/skips; includes the two new migration tests | postgres.log (local-only evidence: `.tmp/validation/audit-request-index-implementation-40d13031-6ec3-48af-9d93-41b87a8c53a5/postgres.log`; not included in a fresh clone) |

Implementation validation summary (local-only evidence: `.tmp/validation/audit-request-index-implementation-40d13031-6ec3-48af-9d93-41b87a8c53a5/validation-summary.json`; not included in a fresh clone) records changed-file hashes and scope checks. The PostgreSQL runner creates its own random-password loopback-only cluster, checks its data_directory before CREATE DATABASE, then the test checks database/directory identity before any migration. It strips application DB_* settings and has no shared-database fallback. Cleanup reported the owned PostgreSQL process stopped, temporary files removed, and private .env/docs/Pull Reques contents unchanged. No existing qaryati database was accessed. No legacy E2E, Newman, Chrome or fresh performance benchmark was run in this implementation phase.

### Measured trade-offs and deployment approval gate

The earlier isolated 100,000-record experiment measured unique-match COUNT p50/p95 8.602/9.295 -> 0.014/0.017 ms and SELECT 8.683/9.268 -> 0.020/0.026 ms. Shared hits fell 1,539 -> 4. The candidate occupied 4,087,808 bytes (3.898 MiB), approximately 70.6% additional Audit index space for that fixture. Shared-ID newest-page SELECT regressed slightly (0.034 -> 0.073 ms median); COUNT improved. INSERT median 0.053 -> 0.058 ms in one pair did not show a stable penalty across repeated phases. INSERTs were rolled back, not a sustained committed-write benchmark. These figures remain local SQL-only evidence, not production API guarantees or new measurements of the implementation.

**Do not start this build against the existing project database before team approval.** Existing migrationsRun=true would automatically apply the pending migration on startup. This work ran the build and an explicitly isolated test harness only; it did not launch AppModule against a configured database.

The migration uses ordinary CREATE INDEX inside the existing transactional migration policy. It can block Audit INSERT/UPDATE/DELETE while building and thus delay business transactions that await Audit. Plan a maintenance window, free disk space, lock/statement timeouts, migration ownership and rollback with the team. Multiple instances must not race startup migrations. The local index build times are not safe estimates for production deployment.

DOWN removes only the index and restores earlier query costs; it preserves data and can itself wait for locks. Exercise only this migration's rollback under an approved plan, not unrelated historical rollbacks. CREATE INDEX CONCURRENTLY is deliberately not used because TypeORM's current all-migrations transaction policy is incompatible; an online rollout would require separate shared-configuration approval. No changes to authentication, session validation, Audit transactions, API contracts, filtering, pagination, sorting or BIGINT handling were made. Production deployment and integration remain pending.
