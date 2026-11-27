# P3 Read Benchmark (Population, Geography, History)

Status: **executed 2026-10-31** (smoke and read profiles, both passed). Raw summaries: `tests/performance/results/p3-read-smoke-raw-sql.json` and `p3-read-read-raw-sql.json`.

Part 1 (below) is the read baseline for migrations V1–V4, before the timeline index. Part 2 (`## Timeline optimization (ADR 008)`) is the before/after evidence for the timeline index added in V6; it supersedes the "stays deferred" conclusion of part 1.

Part 1 results: raw SQL timeline, migrations V1–V4, no timeline index. No ORM version was benchmarked over HTTP, so they show no before/after comparison. The database-level ORM versus raw SQL measurements are a separate piece of evidence, listed at the end.

## Scope

Read-only endpoints, each tagged separately in k6 (`endpoint` tag):

| Tag | Endpoint | Configured | Measured (read) |
|---|---|---|---|
| `population` | `GET /api/v1/villages/:id/population?page=1..2&size=20` | 25 % | 24.2 % (361) |
| `population_status` | `GET /api/v1/villages/:id/population?dataStatus=PENDING\|DISPUTED&page=1&size=20` | 10 % | 10.3 % (153) |
| `timeline` | `GET /api/v1/villages/:id/history/events?page=1..2&size=20` | 30 % | 28.8 % (429) |
| `timeline_big` | `GET /api/v1/villages/:big/history/events?page=1\|50\|500&size=20` | 5 % | 4.7 % (70) |
| `location` | `GET /api/v1/villages/:id/location` | 10 % | 12.1 % (181) |
| `nearby` | `GET /api/v1/villages/:id/nearby-places?page=1&size=20` | 20 % | 19.9 % (296) |

Authentication: one `POST /api/v1/auth/login` in k6 `setup()` (tagged `setup`, excluded from the per-endpoint thresholds). Every measured request sends the JWT; the guard verifies it and loads the user once per request, which is part of every endpoint's real cost. `setup()` also refuses to run unless the large village returns exactly 20000 events, so only the seeded benchmark server can be loaded.

Threshold outcomes: smoke 20/20 and read 26/26 passed (latency, failure rate and checks per endpoint; 6 of the read thresholds only report counts).

Thresholds: no product SLA exists, so every endpoint reuses the project thresholds of `tests/performance/villages-read.js` as a regression guard: p95 < 1000 ms, failed requests < 1 %, checks > 99 %. They are applied per endpoint. An always-true `http_reqs{endpoint}` threshold only makes k6 report per-endpoint counts.

Profiles (`tests/performance/p3-read.js`), with a 1 s think time as in `villages-read.js`:
- `smoke`: 1 VU for 30 s; validates status codes, response shapes and authorization.
- `read`: ramp to 10 VUs over 30 s, hold 2 min, ramp down over 30 s.

## Environment

| Item | Value |
|---|---|
| k6 | `grafana/k6:2.2.0` (k6 v2.2.0, go1.26.5, linux/amd64), Docker 29.9.2 on Windows 11 |
| PostgreSQL | 16.15 (container `qaryati-postgres` of the earlier Compose file), database `qaryati_test` on 127.0.0.1:5433 |
| Schema | migrations V1–V4; `historical_event` indexes: `historical_event_pkey`, `idx_historical_event_village` |
| API | `node dist/main` (production build), port 3100, `PGAPPNAME=qaryati-p3-bench`; every session it opened was on `qaryati_test` and none on `qaryati` |
| Client and server | same machine; k6 reaches the API at `host.docker.internal:3100` |

## Dataset (`tests/performance/p3-seed.sql`)

Only on the local `qaryati_test`; every row prefixed `k6-p3-`; deterministic (`setseed`). Seeded counts were verified before the run: `1|3|201|6030|25000|2010|201`.

| Rows | Count |
|---|---|
| Benchmark user (VIEWER) | 1 |
| Sources | 3 |
| Villages | 201 (200 typical + `k6-p3-201`) |
| Population records | 6030 (30 per village; 10 PENDING, 10 DISPUTED, 10 REJECTED) |
| Historical events | 25000 (25 per typical village, 20000 for `k6-p3-201`) |
| Nearby places | 2010 |
| Locations | 201 |

## Results

### Smoke (1 VU, 30 s): passed

32 requests (30 measured + 2 setup), 0 failed, 60/60 checks, 20/20 thresholds passed. Overall p50 6.81 ms, p95 14.48 ms. The sample per endpoint is too small for latency conclusions; smoke validates correctness only.

### Read (up to 10 VUs, 3 min 30 s): passed

1492 requests (1490 measured + 2 setup), 8.27 requests/s (bounded by the 1 s think time), 0 failed requests (0 %), 2980/2980 checks (100 %), 26/26 thresholds passed.

Overall `http_req_duration`: avg 7.48 ms, p50 6.66 ms, p90 11.39 ms, p95 12.85 ms, p99 17.68 ms, max 57.09 ms. Connection time was effectively zero (connections reused), and `http_req_waiting` (server time) accounts for almost all of the duration.

| Endpoint | Requests | Failed | Checks | p50 ms | p90 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|---|---|---|---|
| `population` | 361 | 0 % | 100 % | 6.93 | 11.30 | 12.78 | 14.24 | 15.49 |
| `population_status` | 153 | 0 % | 100 % | 5.85 | 10.58 | 11.47 | 17.67 | 19.76 |
| `timeline` | 429 | 0 % | 100 % | 6.44 | 10.79 | 11.79 | 13.56 | 17.22 |
| `timeline_big` | 70 | 0 % | 100 % | 13.49 | 18.71 | 21.90 | 24.17 | 25.13 |
| `location` | 181 | 0 % | 100 % | 5.90 | 9.91 | 10.93 | 13.33 | 16.72 |
| `nearby` | 296 | 0 % | 100 % | 6.54 | 10.75 | 11.84 | 13.36 | 17.68 |

### Interpretation

- Every endpoint stays far below the 1000 ms guard. Typical-village reads cluster around 6–7 ms p50 and 11–13 ms p95, including JWT verification, the user lookup, the village existence check and serialization.
- `timeline_big` is the slowest endpoint at about twice the typical latency (p50 13.5 ms, p95 21.9 ms). It reads a 20000-event village at pages 1, 50 and 500; the database-level measurements attribute the extra cost to sorting that village's rows (top-N for early pages, a full sort for deep offsets) and counting them.
- The load is light (10 VUs with think time, about 8 requests/s). It is a baseline for regressions, not a capacity test; the maximum throughput was not measured.
- *(Superseded by part 2 and ADR 008.)* The deferred timeline index (ADR 006) stays deferred: at this load even the deliberately extreme 20000-event village is served in about 22 ms at p95, and typical timelines are no slower than the other endpoints. Revisit with a heavier profile or real data with villages of thousands of events.

## Database-level evidence (separate, not HTTP; ADR 004)

Measured earlier inside a rolled-back transaction on synthetic data (2000 villages × 25 events plus one 20000-event village), per query over one connection, 300 runs:

| Case | ORM (page + COUNT) p50 / p95 | Raw SQL p50 / p95 |
|---|---|---|
| Typical village, page 1 | 1.69 / 3.18 ms | 0.82 / 0.94 ms |
| Large village, page 1 | 4.57 / 5.66 ms | 3.54 / 3.93 ms |
| Large village, offset 19000 | 8.83 / 10.92 ms | 7.89 / 9.48 ms |

A candidate index `(village_id, year_from, year_to, id)` cut the large village's page-1 select from 2.7 ms to 0.05 ms but did not help typical villages or deep offsets and doubled the index size; it was not added at the time. ADR 008 re-measured it on committed data under a 50-VU load and added it (part 2).

## Procedure (current Docker setup)

Updated 2026-11-27 for the current `docker-compose.yml` (PostgreSQL service `postgres`, host port 5433). The runs recorded on this page (2026-10-31 and 2026-11-01) used the earlier `qaryati-postgres` container with V1–V4 (part 1) or V1–V6 (part 2) already applied; their results are unchanged. Commands are for Git Bash from the repository root. If you started the stack with a project name (`docker compose -p <name> up`), add the same `-p <name>` to every `docker compose` command below.

1. Start the database and create the benchmark database once (an existing `qaryati_test` is fine; continue with step 2):
   ```
   docker compose up -d postgres
   docker compose exec -T postgres psql -U qaryati -d postgres -c "CREATE DATABASE qaryati_test"
   ```
2. Start the benchmark API. Variables already set in the process environment take precedence over `.env` (`ConfigModule.forRoot` loads `.env` synchronously and never overrides them); `.env` still supplies credentials and `JWT_SECRET`. On startup the API applies any missing migrations (all 8 on a new database), which also creates the tables the seed needs.
   ```
   npm run build
   DB_HOST=127.0.0.1 DB_PORT=5433 DB_DATABASE=qaryati_test PORT=3100 PGAPPNAME=qaryati-p3-bench node dist/main
   ```
3. In a second shell, confirm the target and a clean state (expected `qaryati_test|8|0`), and that the process is connected only to `qaryati_test` (expected `qaryati_test|1` shortly after startup or a request; idle pool connections close after about 10 s, so an empty result only means the pool is idle, but no other database may ever appear):
   ```
   docker compose exec -T postgres psql -U qaryati -d qaryati_test -Atc "SELECT current_database(), (SELECT count(*) FROM migrations), (SELECT count(*) FROM village WHERE slug LIKE 'k6-p3-%')"
   docker compose exec -T postgres psql -U qaryati -d postgres -Atc "SELECT datname, count(*) FROM pg_stat_activity WHERE application_name = 'qaryati-p3-bench' GROUP BY datname"
   ```
4. Seed. To check both scripts first, run them once with `COMMIT` replaced by `ROLLBACK`. Generate a random benchmark password into a file outside the repository and pass only its argon2 hash:
   ```
   HASH=$(BENCH_PASSWORD="$(cat <private-file>)" node -e "require('argon2').hash(process.env.BENCH_PASSWORD).then(h=>process.stdout.write(h))")
   docker compose exec -T postgres psql -U qaryati -d qaryati_test -v ON_ERROR_STOP=1 -v bench_password_hash="$HASH" < tests/performance/p3-seed.sql
   ```
   The last result sets are the fixture counts (`1|3|201|6030|25000|2010|201`), `VILLAGE_IDS` and `BIG_VILLAGE_ID`.
5. Run k6. `PASSWORD`, `VILLAGE_IDS` and `BIG_VILLAGE_ID` are exported in the shell and passed by name, so the password is not on the command line:
   ```
   mkdir -p tests/performance/results
   MSYS_NO_PATHCONV=1 docker run --rm --add-host=host.docker.internal:host-gateway \
     -v "$(pwd -W)/tests/performance:/work/tests/performance" -w /work \
     -e BASE_URL=http://host.docker.internal:3100 -e EMAIL=k6-p3-viewer@test.local \
     -e PASSWORD -e VILLAGE_IDS -e BIG_VILLAGE_ID -e PROFILE=smoke -e LABEL=smoke-$(date +%Y%m%d) \
     grafana/k6:2.2.0 run --include-system-env-vars --quiet tests/performance/p3-read.js
   ```
   The summary is written to `tests/performance/results/p3-read-<LABEL>.json`. Use a new `LABEL`: the recorded runs used `smoke-raw-sql` and `read-raw-sql` (`-e PROFILE=read`), and reusing those labels overwrites the committed evidence. Use `--include-system-env-vars` with `k6 inspect` too; without it, inspect ignores container variables and resolves the smoke profile.
6. Stop the API and clean up (expected: all zero, the number of migrations unchanged). The cleanup also removes the benchmark user's login sessions (`auth_session`):
   ```
   docker compose exec -T postgres psql -U qaryati -d qaryati_test -v ON_ERROR_STOP=1 < tests/performance/p3-cleanup.sql
   ```
   After the 2026-10-31 run: 0 `k6-p3-` rows, `qaryati_test` back to empty, 4 migrations, no new indexes. With the current schema the count stays at 8. The P3 integration suites can run on this database afterwards.

## Timeline optimization (ADR 008)

Executed 2026-11-01 on `qaryati_test` only (the API's sessions were checked in `pg_stat_activity`: one database, `qaryati_test`). Same dataset (`p3-seed.sql`, counts `1|3|201|6030|25000|2010|201`, big village = 20000 events), same script (`tests/performance/p3-timeline.js`), same build, port 3100. Raw summaries: `tests/performance/results/p3-timeline-{before-1,after-1,before-2,after-2}.json`. Procedure: steps 1–6 of the section above with `p3-timeline.js` and `-e LABEL=...`; `VACUUM ANALYZE historical_event` before each EXPLAIN; afterwards `p3-cleanup.sql` left 0 `k6-p3-` rows and 6 migrations.

### Bottleneck and root cause

`GET /api/v1/villages/:id/history/events` for a village with 20000 events: p50 14–18 ms against 4.5 ms for a typical village, growing with the page number. The database explains it. `EXPLAIN (ANALYZE, BUFFERS)` of the exact `TIMELINE_SQL`, big village, before (V5 schema, page 200 = `OFFSET 3980`):

```
Nested Loop Left Join (actual time=19.434..19.442 rows=20)          Buffers: shared hit=736
  ->  Aggregate (actual time=2.575)                                   -- the count
        ->  Seq Scan on historical_event (rows=20000)  Filter: (village_id = 4904)  Rows Removed: 5000
  ->  Limit (actual time=16.416)
        ->  Sort  Sort Key: year_from, year_to, id
              Sort Method: top-N heapsort  Memory: 1088kB
              ->  Seq Scan on historical_event (rows=20000)
Execution Time: 19.602 ms        (page 1: 9.35 ms, 29 kB sort; page 50: 12.41 ms, 276 kB sort)
```

No index matched the `ORDER BY`, so every request read all 20000 rows of the village and sorted them; the top-N sort grows with `OFFSET + LIMIT`. The count is a second pass over the same rows (about 2.5 ms). Typical villages (25 rows) were already cheap (0.1 ms).

### Optimization

Migration V6 (`AddHistoricalEventTimelineIndex1700000000005`):

```sql
CREATE INDEX ix_historical_event_timeline ON historical_event (village_id, year_from, year_to, id);
DROP INDEX idx_historical_event_village;   -- the new index's prefix covers it
```

The B-tree default (`ASC NULLS LAST`) equals the timeline order, so a page is read in index order and the scan stops after `OFFSET + 20` entries. No query or API change. Down restores `idx_historical_event_village` and drops the new index.

After (same query, `indcheckxmin = false`, no plan forcing). The planner chose the new index on every page:

```
Nested Loop Left Join (actual time=3.948..3.958 rows=20)            Buffers: shared hit=4304
  ->  Aggregate (actual time=2.608)
        ->  Seq Scan on historical_event (rows=20000)  Filter: (village_id = 4904)
  ->  Limit (actual time=1.337)
        ->  Index Scan using ix_historical_event_timeline (rows=4000)  Index Cond: (village_id = 4904)
Execution Time: 4.033 ms
```

| Big village | Before (two EXPLAIN samples) | After (two EXPLAIN samples) | Plan after |
|---|---|---|---|
| Page 1 (offset 0) | 9.35 / 7.98 ms | 2.52 / 2.57 ms | Index Scan, 20 rows, 25 buffers |
| Page 50 (offset 980) | 12.41 / 9.30 ms | 2.78 / 3.21 ms | Index Scan, 1000 rows, 989 buffers |
| Page 200 (offset 3980) | 19.60 / 12.29 ms | 4.03 / 4.48 ms | Index Scan, 4000 rows, 3939 buffers |
| Typical village, page 1 | 0.1 ms | 0.12 ms | Index Only Scan (count) + Index Scan (page) |

The sort is gone. The count still reads all 20000 rows (about 2–2.6 ms) and is now most of the remaining time. The second before-sample was taken after `VACUUM`: the count then used an index-only scan of the small `idx_historical_event_village` (24 buffers), which made that baseline faster.

### HTTP before/after (k6)

Profile: `ramping-vus` 0 → 10 (30 s), hold 10 (1 min), → 50 (30 s), hold 50 (1 min), → 0 (15 s). 0.1 s think time. Mix: typical 40 %, big page 1 30 %, page 50 15 %, page 200 15 %. Sequence: BEFORE-1 (V5) → V6 up → AFTER-1 → V6 down → BEFORE-2 → V6 up → AFTER-2. The migrations were run with the real migration classes while the same API process kept running. All four runs: 0 failed requests, 100 % checks, all thresholds passed.

Means of the two runs per side (ms; throughput in requests/s):

| Scenario | Side | avg | p50 | p95 | p99 | req/s | errors |
|---|---|---|---|---|---|---|---|
| typical | before | 6.25 | 5.10 | 11.87 | 25.98 | 89.9 | 0 % |
| typical | after | 7.66 | 5.29 | 13.98 | 60.51 | 94.0 | 0 % |
| big page 1 | before | 16.53 | 15.09 | 26.26 | 43.67 | 67.5 | 0 % |
| big page 1 | after | **9.74** | **7.28** | **16.57** | 59.17 | 69.5 | 0 % |
| big page 50 | before | 17.72 | 16.29 | 28.07 | 43.45 | 33.4 | 0 % |
| big page 50 | after | **10.02** | **7.68** | **16.74** | 57.07 | 34.6 | 0 % |
| big page 200 | before | 21.51 | 20.03 | 33.45 | 52.20 | 33.9 | 0 % |
| big page 200 | after | **11.40** | **8.77** | **18.38** | 61.82 | 35.2 | 0 % |
| all | before | 13.35 | 12.94 | 26.87 | 41.13 | 224.7 | 0 % |
| all | after | 9.19 | 6.97 | 16.12 | 59.68 | 233.3 | 0 % |

Individual runs (avg / p50 / p95 / p99, req/s):

| Scenario | BEFORE-1 | BEFORE-2 | AFTER-1 | AFTER-2 |
|---|---|---|---|---|
| typical | 5.28 / 4.50 / 8.74 / 21.03, 91.5 | 7.23 / 5.71 / 15.01 / 30.93, 88.4 | 8.86 / 5.40 / 15.97 / 94.32, 93.1 | 6.45 / 5.19 / 11.99 / 26.69, 95.0 |
| big page 1 | 15.26 / 13.79 / 23.28 / 41.27, 68.1 | 17.80 / 16.39 / 29.25 / 46.07, 66.8 | 11.06 / 7.49 / 18.74 / 89.15, 68.8 | 8.41 / 7.07 / 14.41 / 29.18, 70.1 |
| big page 50 | 16.27 / 14.85 / 24.69 / 40.75, 33.8 | 19.17 / 17.73 / 31.46 / 46.15, 33.1 | 11.17 / 7.90 / 18.16 / 84.51, 34.1 | 8.87 / 7.46 / 15.32 / 29.63, 35.1 |
| big page 200 | 19.79 / 18.16 / 29.67 / 50.20, 33.9 | 23.23 / 21.90 / 37.23 / 54.21, 33.9 | 12.91 / 9.10 / 20.37 / 91.33, 34.5 | 9.90 / 8.43 / 16.40 / 32.32, 35.9 |
| all | 12.07 / 12.48 / 23.62 / 37.06, 227.2 | 14.63 / 13.41 / 30.12 / 45.19, 222.2 | 10.47 / 7.18 / 17.94 / 90.79, 230.5 | 7.92 / 6.76 / 14.29 / 28.56, 236.1 |

### Interpretation and variance

- **Big village: the improvement is real and repeatable.** p50 roughly halves on every page (15.1 → 7.3, 16.3 → 7.7, 20.0 → 8.8 ms), p95 drops by 37–45 %, and the page-200 penalty almost disappears. Both after-runs beat both before-runs on avg, p50 and p95 for every big-village scenario.
- **Typical villages: no change.** They read 25 rows either way, and the before/after differences (p50 5.1 vs 5.3 ms) are within run-to-run noise.
- **Run-to-run variance is about 15–20 %** on the same side: BEFORE-2 was slower than BEFORE-1, even though its count plan was cheaper. This is a single shared Windows machine.
- **AFTER-1's p99 (85–94 ms in every scenario, typical included) is an artifact.** The write-cost test (below) ran just before it, and its rolled-back inserts left 6000 dead tuples (heap 3648 kB instead of 2920 kB) until autovacuum ran near the end of the run. The p99 outliers hit typical villages too, which the index cannot affect. AFTER-2, run after `VACUUM`, has p99 29–32 ms. The mean p99 in the summary table includes AFTER-1 and therefore overstates the tail after the change.
- **Throughput rose only 3.8 %** (224.7 → 233.3 req/s). With a 0.1 s think time and at most 50 VUs, the closed-loop profile caps throughput near 50 / (0.1 s + latency), so lower latency barely shows in req/s. This is not a capacity test.

### Write cost

1000 single-row `INSERT`s into `historical_event` (big village) in one transaction, rolled back. Six runs per state, the first discarded as warm-up:

| State | Runs (ms) | Mean | Per insert |
|---|---|---|---|
| With `ix_historical_event_timeline` | 38.24, 38.72, 37.73, 37.51, 37.43 | 37.93 ms | ≈ 38 µs |
| With `idx_historical_event_village` | 39.36, 43.72, 35.27, 35.05, 39.81 | 38.64 ms | ≈ 39 µs |

No measurable difference: the spread within a state (35–44 ms) is larger than the gap between the states. Size is the real cost. Freshly built at 25000 rows, the new index is **1120 kB** against **192 kB** for `idx_historical_event_village`. The old index is small because B-tree deduplication collapses its repeated `village_id` keys; the composite keys are unique and cannot be deduplicated. (ADR 006 measured 1.5 MB for the old index; that copy was bloated.)

### Limitations

- **Skewed synthetic dataset.** One village holds 80 % of the events. That is why the planner seq-scans for the count, and it is an extreme that real data may never reach.
- **Single machine.** k6, the API and PostgreSQL share one Windows host; only two samples per side; variance of about 15–20 %.
- **The count still reads every row of the village** (about 2–2.6 ms for 20000 events). It is now the largest part of the query and is not addressed by the index.
- **Deep OFFSET is still linear.** The index scan reads `OFFSET + 20` entries (3939 buffers at page 200). At very deep pages (offset 19000 in ADR 006) the planner may prefer a sort again. Keyset pagination would fix this, but it changes the API (`docs/future-refactoring.md`).
- **Small write test.** It covers inserts only; updates of `year_from`/`year_to` and bulk loads were not measured.
