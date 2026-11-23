# Authentication and Access-Session Performance Validation

## Existing infrastructure review

The checked-out repository contains `tests/performance/villages-read.js`, an existing k6 workload against a fixed localhost village URL, and `docs/performance-baseline.md`. Those files concern a different workload and are preserved; their historical results are not an authentication baseline. No `.github` directory, `.gitlab-ci.yml` or `azure-pipelines.yml` was found in this working tree. No claim is made about remote organization-level CI configuration.

The PostgreSQL rollback, Newman and Chrome runners already provision owned loopback clusters, verify PostgreSQL data-directory/database identity, use private runtime credentials and clean up owned resources. The new [benchmark runner](../scripts/run-auth-performance.cjs) reuses this isolation pattern without changing those existing runners or requiring k6, another package, extensions or a CI service.

## Reproduction and safety

Windows prerequisites: Node.js 24+, existing project dependencies, PostgreSQL 17 binaries and a current production build. A fresh clone requires its normal dependency setup first; no packages were installed for this implementation. The optional absolute `QARYATI_TEST_PG_BIN` override selects an installed binary directory, never a database target.

```powershell
npm.cmd run build
npm.cmd run benchmark:auth:opt-in -- --preflight-only
node --test test/security/auth-performance.test.cjs
npm.cmd run benchmark:auth:opt-in -- --allow-test-writes
```

Preflight starts no services and creates no database. Actual execution requires explicit opt-in; there are no external URL/database/port, duration or concurrency overrides. The runner allocates unique report directories under ignored `.tmp/validation/auth-performance-<UUID>/results.json`. It never reuses an existing report. Reports contain aggregate measurements, source/build fingerprints where available and sanitized plan structure, not credentials, tokens or HTTP bodies. Raw local reports are absent from a fresh clone and are not automatically published.

The benchmark creates a new random database in its own temporary PostgreSQL cluster. Cluster identity is checked before CREATE DATABASE; database and data-directory identity are checked again before migrations/application startup. A private IPC backend validates its ownership marker before importing AppModule. It uses a disposable working directory and an environment allowlist, so the project `.env` cannot supply configuration. PostgreSQL and the test backend bind to 127.0.0.1; the load generator accepts only its own port and fixed authentication/users routes. Existing local qaryati and shared databases are never targets.

The backend uses the compiled production AppModule, guards, Request ID, F19 operational logger, exception envelope and ValidationPipe policy. Its test bootstrap binds explicitly to loopback and omits Swagger rendering, which is not a workload. Framework startup logs are suppressed; production operational events still execute with discarded output. Browser authentication remains at its normal disabled default; this is a Bearer/HTTP benchmark, not Browser/HTTPS validation.

Limits: one backend instance, one load-generator process, concurrency at most 8 for reads and 2 for login, 10 client sockets, at most 2,000 requests per read phase, 5-second HTTP/query probe timeouts and a 180-second overall cancellation timer. Normal cleanup closes the backend before stopping PostgreSQL and deletes only the verified owned temporary directory. Abrupt process termination/power loss can prevent cleanup; inspect leftovers rather than deleting arbitrary paths. Same-user filesystem tampering and production process supervision are not certified by this tool.

## Workload and measurement methodology

- Fixture: 1 enabled ADMIN and 1,000 synthetic VIEWER accounts. Password hashing uses the existing Argon2id policy; fixture creation/hashing is outside measurement. Fixtures are not real accounts.
- Login: discard one successful warm-up, then measure four serial successful logins. Fill the unchanged per-IP budget and send a controlled 12-request burst. After its 61-second cooldown, send eight attempts at concurrency two: five successes and three 429 responses are required. No IP rotation, forwarded-header spoofing, relaxed test limit or restarts are used to evade the policy.
- Protected reads: GET `/api/v1/users/{id}` at concurrency 1, 4 and 8, each with a separate warm-up capped at 1 second / 1,000 requests and up to 3 seconds of measurement, capped at 2,000 measured requests. This includes JWT verification, registry check, current-account authorization and user lookup/serialization; it does not isolate cryptographic time.
- Pagination: GET `/api/v1/users/paginated?size=20` at concurrency 4, with a warm-up capped at 1 second / 1,000 requests and up to 3 seconds / 1,500 requests. Role/status mutations, user creation and user-search scaling are not benchmarked.
- Registry SQL: extract the exact parameterized SELECT used by AccessSessionService.assertActive. Measure 100 sequential round trips after 20 warm-up queries, first with the login-created rows and then with 10,000 additional synthetic active sessions distributed over the 1,000 fixture accounts. Run ANALYZE and one EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) per population. Saved plans omit filter values and identifiers. The larger population is for the separate SQL probe; HTTP read phases precede it.
- Revocation: four workers issue 80 reads using a dedicated session while logout executes. Already authorized requests may return 200. A separate 40-request phase begins only after the complete 204 acknowledgement and requires all responses to be 401. Logout-all additionally must invalidate another independently issued session.
- Coarse database sampling: every 200 ms during phase workloads, observe connection states/wait categories, excluding the sampler itself. This adds a small DB workload. A snapshot can miss short waits and is not per-request query tracing. No pg_stat_statements extension is installed.

Latency is measured with a monotonic clock from request creation through complete response consumption. p50/p95/p99 use nearest-rank selection. Successful 2xx latency is separated from rejected 4xx latency, with per-status distributions. HTTP non-2xx rate and unexpected-outcome rate are different metrics: expected 401/429 responses are still non-2xx, not successful authentication. Warm-ups and policy cooldown are not included in measured phase throughput.

This is a closed-loop workload: workers wait for responses. There is no fixed arrival-rate model and no coordinated-omission correction. Small login samples make tail percentiles descriptive maxima, not reliable population-tail estimates. Short request-capped bursts are not sustained capacity or a replacement for the 5-attempts-per-60-seconds policy. Phases run in fixed order and share warmed caches/JIT; this limits causal comparisons.

## Results and analysis

Actual run tables, evidence paths, environment details and recommendations are recorded below after completed isolated executions. No production SLO or before/after optimization improvement is assumed.

## Executed environment and evidence

Both isolated executions completed on 2026-11-21. Run A: 2026-11-21T15:14:45.435Z to 2026-11-21T15:16:01.879Z. Run B: 2026-11-21T15:18:28.993Z to 2026-11-21T15:19:41.359Z (UTC). Run A was the initial execution; Run B adds source/build fingerprints, actual warm-up counts and configuration bookkeeping. HTTP workloads/security policy were the same, but these are short local observations, not statistically controlled replicas. Neither report is overwritten.

- Run A raw aggregate report (local-only evidence: `.tmp/validation/auth-performance-45d35aeb-4f65-4f27-96d5-1e735d4ca3fe/results.json`; not included in a fresh clone)
- Run B raw aggregate report (local-only evidence: `.tmp/validation/auth-performance-3fbbb081-c185-4a3b-b74d-13ed83a22bcd/results.json`; not included in a fresh clone)

Run B used v24.21.0, PostgreSQL 17.2 on x86_64-windows, compiled by msvc-19.42.34435, 64-bit, Windows 10.0.26300, Intel(R) Core(TM) i7-10750H CPU @ 2.60GHz, 12 available logical CPUs and 15.83 GiB physical memory. One backend, client and PostgreSQL shared the machine. Temporary PostgreSQL settings: max_connections=100, shared_buffers=128MB, fsync=on, synchronous_commit=on. No durability setting was disabled. Run B verified 504 implementation/build/package fingerprints unchanged during execution.

### Successful-response latency and phase throughput

All times are milliseconds. p50 / p95 / p99 below include **2xx samples only**. RPS counts all completions in that phase; mixed login RPS includes 429 and is not successful-authentication capacity. The serial login and concurrent login rows have only four and five successful samples respectively.

| Run | Workload            | Concurrency | Requests / 2xx samples | Actual seconds | Phase RPS | 2xx p50 / p95 / p99 (ms)   | HTTP status counts |
| --- | ------------------- | ----------- | ---------------------- | -------------- | --------- | -------------------------- | ------------------ |
| A   | loginSerial         | 1           | 4 / 4                  | 0.253          | 15.798    | 60.506 / 71.417 / 71.417   | 200: 4             |
| A   | loginConcurrent     | 2           | 8 / 5                  | 0.259          | 30.907    | 79.942 / 125.860 / 125.860 | 200: 5; 429: 3     |
| A   | authenticatedReadC1 | 1           | 1554 / 1554            | 3.001          | 517.787   | 1.821 / 2.606 / 3.312      | 200: 1554          |
| A   | authenticatedReadC4 | 4           | 2000 / 2000            | 1.849          | 1081.484  | 3.545 / 4.754 / 6.943      | 200: 2000          |
| A   | authenticatedReadC8 | 8           | 2000 / 2000            | 1.755          | 1139.596  | 6.855 / 8.831 / 10.463     | 200: 2000          |
| A   | paginatedUsersC4    | 4           | 1500 / 1500            | 2.213          | 677.898   | 5.722 / 8.024 / 9.967      | 200: 1500          |
| B   | loginSerial         | 1           | 4 / 4                  | 0.231          | 17.338    | 58.538 / 58.645 / 58.645   | 200: 4             |
| B   | loginConcurrent     | 2           | 8 / 5                  | 0.266          | 30.081    | 79.777 / 135.433 / 135.433 | 200: 5; 429: 3     |
| B   | authenticatedReadC1 | 1           | 2000 / 2000            | 2.634          | 759.255   | 1.232 / 1.747 / 2.140      | 200: 2000          |
| B   | authenticatedReadC4 | 4           | 2000 / 2000            | 1.321          | 1513.782  | 2.507 / 3.257 / 5.515      | 200: 2000          |
| B   | authenticatedReadC8 | 8           | 2000 / 2000            | 1.199          | 1668.675  | 4.652 / 5.586 / 7.331      | 200: 2000          |
| B   | paginatedUsersC4    | 4           | 1500 / 1500            | 1.588          | 944.584   | 3.970 / 5.936 / 6.769      | 200: 1500          |

The serial-login bursts achieved 17.338 completions/s during just 0.231 seconds. This is **not** a sustained permitted login rate: the unchanged policy still accepts only five attempts per 60 seconds per IP. The concurrent-login phase completed eight requests, of which five authenticated and three were rate-limited; its successful-completion burst rate was 18.801 /s, also not a sustained quota.

### Rejections, rate limiting and revocation (Run B)

| Phase                         | Requests | Status counts   | Non-2xx rate | Unexpected-outcome rate | Rejected p50 / p95 / p99 (ms) |
| ----------------------------- | -------- | --------------- | ------------ | ----------------------- | ----------------------------- |
| rateLimitBurst                | 12       | 429: 12         | 100.0%       | 0.0%                    | 2.549 / 5.178 / 5.178         |
| loginConcurrent               | 8        | 200: 5; 429: 3  | 37.5%        | 0.0%                    | 1.034 / 1.075 / 1.075         |
| revocationInFlightReads       | 80       | 200: 8; 401: 72 | 90.0%        | 0.0%                    | 2.083 / 2.836 / 3.297         |
| revocationPostAcknowledgement | 40       | 401: 40         | 100.0%       | 0.0%                    | 1.775 / 2.312 / 2.348         |

Run B logout acknowledged in 10.776 ms. Of 80 overlapping reads, 8 returned 200 and 72 returned 401. This is consistent with requests authorized before revocation being allowed to finish; it is not a formal linearizability proof. All 40 requests started after the acknowledgement returned 401. Logout-all took 5.508 ms and a different session then returned 401. Run A independently had 7/73 overlapping 200/401 results and 40/40 post-acknowledgement 401 results.

The expected 429 responses remained genuine HTTP rejections. Both runs required five successful logins and three 429 responses in the concurrent-login phase, with Retry-After validation. All measured workloads had zero unexpected outcomes; this does not mean their non-2xx rates were zero.

### Session lookup query measurements (Run B)

| Population       | Measured round trips | Client p50 / p95 / p99 (ms) | EXPLAIN execution (ms) | Plan                          | Shared hit/read blocks |
| ---------------- | -------------------- | --------------------------- | ---------------------- | ----------------------------- | ---------------------- |
| 5 login sessions | 100                  | 0.186 / 0.238 / 0.255       | 0.012                  | Index Scan, auth_session_pkey | 2 / 0                  |
| 10,005 sessions  | 100                  | 0.232 / 0.372 / 0.495       | 0.012                  | Index Scan, auth_session_pkey | 3 / 0                  |

The production parameterized SELECT used the existing primary-key index and returned one row in both plans. These are warm-cache, sequential SQL probes; EXPLAIN execution time excludes client/network round trip and is a single instrumented observation per population, not a p95 distribution. The HTTP workloads used the smaller session population. There was no query/index optimization between populations, so this is not before/after optimization evidence.

During the Run B authenticated phases, maximum observed API connections were 1, 4 and 8; pagination observed 8 retained connections. Sampled active connections never exceeded 2 across those read workloads. No Lock wait was sampled. There were only 5-13 snapshots per measured read phase, so zero sampled waits does not prove zero short waits or exclude application pool/event-loop queueing. No backend CPU profile, queue-time trace or disk/cold-cache benchmark was collected.

### Warm-up and completion checks

Run B excluded one login and readC1: 641 reads over 1.000 s; readC4: 1000 reads over 0.768 s; readC8: 1000 reads over 0.783 s; paginated: 973 reads over 1.003 s from measured throughput. Actual phases may finish before the nominal duration when their request cap is reached; tables report actual elapsed time.

Both runs returned PASS and recorded stopped backend/PostgreSQL, removed owned temporary resources and unchanged preserved inputs. Eight focused tool tests passed with no failures/skips; these validate argument/target restrictions, percentile calculation, status separation and rejection of standalone private-worker invocation. They are not the application Jest regression suite, which was not rerun for this tooling-only change.

## Evidence-backed findings and recommendations

1. **Do not increase concurrency blindly.** In Run B, moving from 4 to 8 raised throughput by 10.2% but increased p95 by 71.5%. Run A showed the same diminishing-return direction. This identifies a saturation trend in this combined local system, not its exact cause. Measure backend CPU/event-loop and pool queue time before changing worker counts or pool settings.
2. **Keep the current session primary-key index.** The measured lookup remained an index scan after adding 10,000 rows. This does not justify a new composite index or schema change. Sequential warm-cache probes cannot rule out a bottleneck at larger scale or under another workload.
3. **Profile before combining authorization queries.** Current request paths include registry and current-user reads, with additional controller queries. A joined safe projection may be a future candidate, but no gain was measured and any proposal must preserve exact IDs, current RBAC and revocation semantics. Do not add a positive authentication cache that delays revocation merely to improve latency.
4. **Investigate pagination separately if needed.** Its lower throughput than single-user reads at the same concurrency is observed. More rows, counting/sorting and serialization are plausible contributors; their individual cost is not established. Capture the actual generated SQL and profiles on the same isolated fixture before choosing an index or changing API behavior.
5. **Collect more repeated evidence before setting SLOs.** Run-to-run read RPS varied substantially (for example C4: 1081.484 vs 1513.782). Ambient workload, JIT/cache state and shared client/server resources were not controlled. Longer approved multi-window runs are needed for meaningful login p99 while retaining the rate policy. No production capacity number or arbitrary CI latency threshold is justified.
6. **Keep CI bounded and optional.** The eight database-independent tool tests are suitable for a future lightweight job. Full Windows/PostgreSQL performance runs should remain opt-in until runner hardware/prerequisites and a stable comparison methodology are agreed. No CI workflow, new dependency or production optimization was added here.

## Scope limits

This is local bounded load testing, not an internet-scale stress/soak test, a production capacity certificate, a Browser/HTTPS benchmark or a full security regression. It does not measure a reverse proxy, TLS, external logging collector, distributed rate storage, replica databases, many source IPs, password recovery or Refresh Tokens. No production behavior, migration, security setting or shared database was changed. The historical village baseline and all previous validation evidence remain unchanged.

## Final tooling validation

Eight focused tool tests and three separate negative CLI checks passed. Missing opt-in, an external-target argument and an invalid binary override each exited nonzero without creating any report directory or starting infrastructure. Dependency declarations still match the unchanged lockfile; no new dependency was installed. The final run recorded 7644 measured-phase HTTP requests, 3615 discarded warm-up requests and three control requests (11262 total). Tool validation details (local-only evidence: `.tmp/validation/auth-performance-3fbbb081-c185-4a3b-b74d-13ed83a22bcd/tool-validation.json`; not included in a fresh clone) and test output (local-only evidence: `.tmp/validation/auth-performance-3fbbb081-c185-4a3b-b74d-13ed83a22bcd/tool-tests.tap`; not included in a fresh clone).

The HTTP read workload repeatedly accesses the same ADMIN identity and page one; the SQL probe repeatedly accesses one valid session. These hot-key/cache conditions are deliberate and do not represent random users, diverse search terms or cold storage. Neither run provides confidence intervals or production CPU/pool attribution.
