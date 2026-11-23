# Audit Request ID Index: Isolated Before/After Experiment

## Decision and approval boundary

Date: 2026-11-21. The experiment supports a **non-unique B-tree on audit_log.request_id** for selective Audit correlation searches at the tested 100,000-record scale. No production index, entity, migration, application code, package, or API contract was changed. Implementation still requires separate approval and team review. No claim of production readiness or universal query improvement is made.

## Evidence and reproducibility

- Raw measurements (local-only evidence: `.tmp/validation/audit-request-index-6137c759-c5f3-4c0f-8c6c-661d2e97875c/results.json`; not included in a fresh clone): 2026-11-21T16:20:45.348Z to 2026-11-21T16:21:07.880Z UTC, PASS.
- [Runner](../scripts/experiment-audit-request-index.cjs): reuses the reviewed owned-cluster safety lifecycle from [SQL profiling](auth-database-profiling.md), with a separate experiment source and unique output directory. The original runner and reports remain unchanged.
- Verification summary (local-only evidence: `.tmp/validation/audit-request-index-6137c759-c5f3-4c0f-8c6c-661d2e97875c/verification.json`; not included in a fresh clone).

```powershell
node --check scripts/experiment-audit-request-index.cjs
node scripts/experiment-audit-request-index.cjs --preflight-only
# Explicit authorization to create and remove the runner-owned local cluster:
node scripts/experiment-audit-request-index.cjs --allow-test-writes
```

Prerequisites: existing node_modules and current dist build, Windows PostgreSQL 17 tools (QARYATI_TEST_PG_BIN accepts an absolute binary-directory override), available localhost port and temporary storage. No package installation or npm script modification. No external database target argument is accepted. A normal run verifies its new cluster data_directory before database creation, then database identity before migrations and every experimental DDL phase. Existing migrations establish only the isolated baseline. It does not load .env, launch an HTTP server, or authenticate test users. Synthetic password fields are non-login placeholders, never actual credentials.

## Environment and workload

Same host as the earlier profile: Node v24.21.0, Windows x64, Intel i7-10750H, 12 logical CPUs, approximately 15.83 GiB RAM. PostgreSQL 17.2, shared_buffers=128MB, work_mem=4MB, fsync=on, synchronous_commit=on. UTF-8, locale C. Pool maximum two plus a sequential pg measurement connection. Hardware/resource availability and background host activity are uncontrolled.

10,000 synthetic users and exactly **100,000 Audit records** span 30 days. Of these, 99,900 have distinct Request IDs, and 100 newest records share one Request ID. Two Audit record IDs are adjacent BIGINT values 9007199254740992 and 9007199254740993. This preserves the earlier workload scale, projection, role/action mix and approximate row width, while deliberately adding a multi-row correlation case. It is not a production traffic distribution. No null-ID, long-ID, multilingual-collation or high-cardinality retention extrapolation is made.

The real compiled AuditReaderService produces COUNT and paginated SELECT SQL. AuditService.record produces the INSERT, using the existing EntityManager and FK. The runner captures templates and parameters in memory; reports retain templates and parameter types, not values, secrets or raw errors.

Cases: one match, 100 shared matches (page 1 and 2, size 20), no match, and Request ID combined with actor/action filters. Separate measurements do not constitute an HTTP endpoint benchmark or security/RBAC retest.

## Equivalent-condition methodology

Four phases run on the same owned database: baseline -> indexed -> rollback-baseline -> indexed-repeat. Only the temporary candidate is created/dropped. Each phase uses VACUUM (ANALYZE) audit_log and identical workload order, ten discarded warm-ups per statement, then 50 measured EXPLAIN samples for each of ten read profiles and 100 for Audit INSERT. Total: **2,400 measured EXPLAIN executions and 440 warm-ups**. The repeated phases reduce, but cannot eliminate, time/order bias.

Every EXPLAIN uses ANALYZE, BUFFERS and JSON under READ COMMITTED. All execute in rollback transactions with 10-second statement and 5-second lock timeouts. INSERT therefore actually executes, but its row is rolled back. Sequence advancement, WAL, index work and MVCC effects are not undone. VACUUM does not shrink heap files, so small heap growth is recorded below rather than attributed to index storage. The fixture remains logically 100,000 rows.

p50/p95 use nearest rank. These are PostgreSQL server execution milliseconds, excluding planning, BEGIN/COMMIT, network, HTTP, connection-pool queues and commit fsync. Raw evidence includes planning times and every sanitized measured plan. Buffer counts below are from the final representative plan, not aggregate counters over the sample set. All representative shared-read counts were zero: warm-cache results, not physical disk measurements. No forced planner settings or disabled security controls were used.

## Before/after measurements

Values: **p50 / p95 milliseconds**. Buffer column: shared hits before / after.

| Statement           | Baseline      | Indexed       | Shared hit blocks |
| ------------------- | ------------- | ------------- | ----------------- |
| unique-count        | 8.602 / 9.295 | 0.014 / 0.017 | 1539 / 4          |
| unique-select       | 8.683 / 9.268 | 0.020 / 0.026 | 1539 / 4          |
| shared-page1-count  | 7.814 / 8.549 | 0.026 / 0.050 | 1539 / 5          |
| shared-page1-select | 0.034 / 0.053 | 0.073 / 0.093 | 3 / 6             |
| shared-page2-count  | 8.046 / 8.772 | 0.027 / 0.037 | 1539 / 5          |
| shared-page2-select | 0.044 / 0.066 | 0.074 / 0.094 | 4 / 6             |
| absent-count        | 7.802 / 8.465 | 0.013 / 0.018 | 1539 / 3          |
| absent-select       | 7.760 / 8.523 | 0.018 / 0.029 | 1539 / 3          |
| combined-count      | 6.998 / 7.809 | 0.026 / 0.032 | 1539 / 6          |
| combined-select     | 7.133 / 7.875 | 0.033 / 0.057 | 1539 / 6          |
| audit-insert        | 0.053 / 0.076 | 0.058 / 0.076 | 8 / 9             |

Unique-match COUNT median improved about **614x**, and SELECT about **434x** in the first pair. Buffers fell from 1,539 to 4 per statement. These ratios concern very small SQL-only durations, not whole-API speedups. Do not sum individual p95 values into an endpoint p95.

The shared Request ID SELECT is a measured counterexample: page 1 increased from 0.034 to 0.073 ms because the original created_at index found the newest matches quickly, whereas the new plan fetches/sorts the 100 matching records. COUNT still fell from 7.814 to 0.026 ms. The pattern repeated for page 2. Therefore a significant selective-read benefit coexists with a small absolute regression on this newest-clustered SELECT distribution. Other correlation distributions may behave differently.

### Execution plans

| Statement           | Baseline plan                                               | Indexed plan                                                   |
| ------------------- | ----------------------------------------------------------- | -------------------------------------------------------------- |
| unique-count        | Aggregate -> Seq Scan                                       | Aggregate -> Index Only Scan [idx_audit_request_id_experiment] |
| unique-select       | Limit -> Sort -> Seq Scan                                   | Limit -> Sort -> Index Scan [idx_audit_request_id_experiment]  |
| shared-page1-count  | Aggregate -> Seq Scan                                       | Aggregate -> Index Only Scan [idx_audit_request_id_experiment] |
| shared-page1-select | Limit -> Incremental Sort -> Index Scan [idx_audit_created] | Limit -> Sort -> Index Scan [idx_audit_request_id_experiment]  |
| shared-page2-count  | Aggregate -> Seq Scan                                       | Aggregate -> Index Only Scan [idx_audit_request_id_experiment] |
| shared-page2-select | Limit -> Incremental Sort -> Index Scan [idx_audit_created] | Limit -> Sort -> Index Scan [idx_audit_request_id_experiment]  |
| absent-count        | Aggregate -> Seq Scan                                       | Aggregate -> Index Only Scan [idx_audit_request_id_experiment] |
| absent-select       | Limit -> Sort -> Seq Scan                                   | Limit -> Sort -> Index Scan [idx_audit_request_id_experiment]  |
| combined-count      | Aggregate -> Seq Scan                                       | Aggregate -> Index Scan [idx_audit_request_id_experiment]      |
| combined-select     | Limit -> Sort -> Seq Scan                                   | Limit -> Sort -> Index Scan [idx_audit_request_id_experiment]  |
| audit-insert        | ModifyTable -> Result                                       | ModifyTable -> Result                                          |

Index-only scans are aided by the vacuumed visibility map. Continuously written production tables may require heap fetches, reducing that benefit. The index does not cover the response projection, ordering, actor/action filters or unfiltered COUNT; none of those guarantees is claimed.

### Reversal and replication

| Phase             | Unique COUNT p50/p95 | Unique SELECT p50/p95 | INSERT p50/p95 |
| ----------------- | -------------------- | --------------------- | -------------- |
| baseline          | 8.602 / 9.295        | 8.683 / 9.268         | 0.053 / 0.076  |
| indexed           | 0.014 / 0.017        | 0.020 / 0.026         | 0.058 / 0.076  |
| rollback-baseline | 8.719 / 9.598        | 8.428 / 8.976         | 0.058 / 0.099  |
| indexed-repeat    | 0.014 / 0.019        | 0.020 / 0.024         | 0.054 / 0.076  |

Dropping the candidate restored broad-scan cost, and rebuilding restored selective lookup performance. This is stronger evidence than comparing two unrelated historical runs, but remains one local experiment with sequential warm-cache samples.

## Storage and write trade-offs

| Phase             | Heap bytes | All index bytes | Candidate bytes | Total relation bytes |
| ----------------- | ---------- | --------------- | --------------- | -------------------- |
| baseline          | 12607488   | 5791744         | 0               | 18440192             |
| indexed           | 12623872   | 9879552         | 4087808         | 22544384             |
| rollback-baseline | 12632064   | 5791744         | 0               | 18464768             |
| indexed-repeat    | 12640256   | 9887744         | 4087808         | 22568960             |

The candidate occupies **4,087,808 bytes (3.898 MiB)** at this fixture size, increasing existing Audit index storage by approximately **70.6%**. It took 58.831 ms and 60.568 ms wall time to build in the two isolated local runs. Those build times are not maintenance-window estimates for a deployed system. Whole relation growth includes aborted-insert/MVCC effects; use candidate pg_relation_size for the actual index allocation.

INSERT first-pair median changed 0.053 -> 0.058 ms (+0.005 ms, about 9.4%); p95 stayed 0.076 ms. In the reversal/repeat pair, median changed 0.058 -> 0.054 ms, and p95 0.099 -> 0.076 ms. The extra index adds one representative shared hit (8 -> 9), but these observations **do not establish a stable write-latency penalty**. Small differences overlap host/order/MVCC variation.

The insert probe repeatedly uses the same safe metadata and Request ID, with each transaction rolled back. It measures executed single-row INSERT/FK/index work, not committed random-ID insertion throughput, long-term index growth, WAL volume, sustained concurrency, full business transaction latency or fsync. Those remain limitations, not passing performance claims. An extra production index necessarily needs maintenance/storage and can affect atomic Audit write throughput; deployed-scale costs should be measured if materially important.

## Functional correctness

All five real reader cases were compared against full canonical response digests before and after insertion probes in every phase and once after final index removal. Exact totals, totalPages, page/size/content and safe response metadata stayed identical. The two 20-row shared-ID pages were non-overlapping; both adjacent large IDs remained exact strings and ordered correctly. Missing IDs returned empty content and zero total. Combined actor/action/request filtering matched one row. The 100 shared Request IDs survived both successful non-unique index builds: Request ID is a correlation key, never a uniqueness/idempotency constraint.

Final logical row count remained 100,000. The candidate was explicitly dropped before database cleanup. No HTTP/JWT/CSRF/RBAC behavior was modified or newly certified by these database-level checks.

## Proposed production implementation — NOT IMPLEMENTED

1. Obtain approval for a new non-unique index and coordinate shared migration registration. Confirm real correlation lookup frequency/retention and whether the local benefits justify write/storage overhead at expected size.
2. Add a NEW TypeORM migration, tentatively `src/database/migrations/1700000000003-AddAuditRequestIdIndex.ts` (recheck timestamp/name availability first). `up`: CREATE INDEX idx_audit_request_id ON audit_log(request_id). `down`: DROP INDEX idx_audit_request_id. No historical migration changes and no UNIQUE. A name collision should fail for investigation, rather than silently accept a potentially different index definition.
3. Register the migration in the existing explicit migrations list in [AppModule](../src/app.module.ts), which is shared infrastructure requiring team review. A matching named @Index on [AuditLog](../src/audit/entities/audit-log.entity.ts) can keep metadata descriptive; synchronize remains false. Neither file has been edited here.
4. For a maintenance-window deployment, ordinary CREATE INDEX matches current transactional migration policy but can block Audit writes during build and thus delay business transactions. Current migrationsRun=true executes pending migrations at application startup. Do not deploy this change casually while another instance serves writes. Check migration ledger, permissions, locks, free space, backup/recovery policy and rollout ownership first.
5. If online CREATE INDEX CONCURRENTLY is required, STOP for a separate migration-execution design: installed TypeORM defaults to all migrations in one transaction. CONCURRENTLY cannot run inside that transaction; changing shared transaction policy is not included in this proposal. Failed concurrent builds may leave invalid indexes requiring explicit handling.
6. Rollback drops only the new index; Audit records, sessions, API responses and schema columns remain intact. Dropping may require locks and restores the prior scan cost. Test down/up in isolation. Never roll back unrelated historical migrations or drop audit_log.

### Required regression and acceptance checks

- Isolated migration up/down/up; existing indexes and all records unchanged; inspect actual non-unique definition, with repeated and null Request IDs accepted.
- Audit filters, combined filters, empty results, deterministic pagination/tied timestamps, precise adjacent BIGINT IDs, metadata redaction, ADMIN-only HTTP access and no-store unchanged.
- Atomic Audit writes and rollback on insertion failure, user create/role/status changes, last-enabled-ADMIN concurrency protection and session revocation regressions.
- Full safe Jest, isolated PostgreSQL integration and relevant Newman regressions after implementation. Historical counts are not results of this experiment.
- Repeat this workload plus realistic committed INSERT/batch workloads if production write volume matters. Compare stable plans/storage and distributions, not just a single ratio; the small shared-page SELECT regression should remain visible.
- Production deployment, rollback, shared registration and startup migration policy must be approved separately.

## Scope and remaining limitations

Added only `scripts/experiment-audit-request-index.cjs` and this report, plus a unique ignored local evidence directory. No production source/entity/index/migration, package/dependency, spreadsheet, historical evidence or Git state was changed. Fingerprints verified 504 input files unchanged, including source, compiled output and package files. Existing .env and docs/Pull Reques were checked privately for unchanged content. The owned cluster stopped successfully and its temporary files were removed. The existing qaryati database and shared infrastructure were never accessed.

No full Jest, build, Newman, Chrome, old benchmark or production test was rerun; this phase is a bounded database experiment. Syntax, opt-in/target rejection, preflight, Markdown links, formatting and evidence consistency were checked separately. Raw ignored local links will not exist in a fresh clone unless the sanitized evidence is separately approved for delivery. **STOP for approval before implementing any production migration or index.**
