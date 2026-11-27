# Task 3 – Team Performance Validation

## 1. Status and Scope

**Project:** Qaryati

**Validation date:** November 27, 2026

**Overall status:** PASS

This report consolidates team-level performance evidence, including newly executed authenticated read and write benchmarks and previously recorded before/after optimization results.

| Required deliverable | Status |
|---|---|
| Implement k6 authenticated write scenario | Completed |
| Execute read benchmarks | PASS |
| Execute write benchmarks | PASS |
| Record and analyze results | Completed |
| Verify before/after optimization evidence | Completed |
| Verify isolated database cleanup | PASS |

## 2. Testing Environment

- Backend: NestJS

- Database: PostgreSQL 18.6

- Performance testing tool: Grafana k6 v2.4.0

- Node.js: v24.21.0

- Authentication: JWT Bearer Token

- Execution environment: Local Windows machine

- Database isolation: Temporary PostgreSQL cluster

- Production data: Not used

The existing application security configuration and database migrations were preserved.

## 3. Authenticated Write Scenario

A new team-level authenticated write scenario was implemented to cover three core business modules: Village, Population, and History.

**Implementation files:**

- `tests/performance/team-authenticated-write.js`

- `frontend/scripts/run-team-write-isolated.cjs`

The scenario performs authentication, executes six write operations per workflow, verifies HTTP responses and entity versions, and logs out after execution.

### Workload Configuration

| Parameter | Value |
|---|---:|
| Virtual users | 5 |
| Planned iterations | 50 |
| Completed workflows | 50 |
| Interrupted iterations | 0 |
| Business write requests | 300 |
| Total HTTP requests | 302 |
| Execution time | Approximately 0.93 seconds |

### Operations Covered

1. Create village.

2. Update village.

3. Create population record.

4. Update population record.

5. Create historical event.

6. Update historical event.

Each update verifies entity identity and successful version increment.

## 4. Read Benchmark

The existing P3 authenticated read benchmark was executed using a newly created isolated PostgreSQL database.

The dataset included 201 villages, 6,030 population records, and 25,000 historical events, including one village containing 20,000 historical events.

### Workload Configuration

- Smoke test: 1 virtual user.

- Read benchmark: Up to 10 virtual users.

- Read benchmark duration: Approximately 181 seconds.

- Think time: 1 second.

- Completed read iterations: 1,490.

### Read Results by Endpoint

All latency values are in milliseconds.

| Endpoint | Requests | Average | P95 | P99 |
|---|---:|---:|---:|---:|
| Population | 346 | 8.06 | 18.26 | 27.13 |
| Population Status | 161 | 7.74 | 17.03 | 32.85 |
| Timeline | 450 | 7.46 | 16.12 | 20.52 |
| Large Timeline | 73 | 13.84 | 27.54 | 62.63 |
| Location | 155 | 7.74 | 15.78 | 19.19 |
| Nearby | 305 | 7.89 | 18.42 | 23.46 |

All endpoint performance thresholds passed.

The large timeline endpoint recorded the highest latency, which is consistent with its larger dataset and query workload.

## 5. Write Benchmark Results

All latency values are in milliseconds.

| Operation | Requests | Average | P95 | P99 |
|---|---:|---:|---:|---:|
| Village Create | 50 | 16.35 | 68.19 | 79.00 |
| Village Update | 50 | 12.90 | 20.32 | 21.81 |
| Population Create | 50 | 14.24 | 24.53 | 27.80 |
| Population Update | 50 | 13.17 | 17.16 | 23.47 |
| History Create | 50 | 10.66 | 14.14 | 18.67 |
| History Update | 50 | 11.59 | 16.02 | 17.68 |

Village creation recorded the highest P95 latency, while historical event creation recorded the lowest.

All six operations satisfied the configured P95 threshold of 1,000 ms.

### Threshold Validation

| Threshold | Result |
|---|---|
| HTTP failure rate = 0% | PASS |
| Unexpected outcome rate = 0% | PASS |
| Successful checks = 100% | PASS |
| Completed workflows = 50 | PASS |
| P95 below 1,000 ms for every write operation | PASS |

## 6. Consolidated Benchmark Results

| Metric | P3 Read | Team Write | Authenticated Users |
|---|---:|---:|---:|
| HTTP requests | 1492 | 302 | 147 |
| Average latency (ms) | 8.09 | 13.47 | 13.32 |
| P95 latency (ms) | 18.42 | 20.40 | 63.98 |
| P99 latency (ms) | 26.78 | 70.40 | 93.19 |
| Requests per second | 8.25 | 325.25 | 4.51 |
| HTTP failure rate | 0% | 0% | 0% |
| Successful checks | 2980/2980 | 753/753 | 241/241 |
| Status | PASS | PASS | PASS |

Overall HTTP metrics include authentication and control requests where applicable.

The authenticated Users benchmark additionally validated user listing, user creation, and user deactivation.

### Analysis

All three benchmarks completed successfully without HTTP failures or failed functional checks.

The read benchmark demonstrated low response times across six read endpoints.

The team write benchmark demonstrated successful concurrent creation and modification of core business entities.

The write benchmark achieved approximately 325 requests per second during a short local execution. This value must not be interpreted as sustained production capacity.

Throughput values are not directly comparable because the workloads use different concurrency levels, execution durations, and waiting periods.

## 7. Before/After Optimization Evidence

Previously recorded historical timeline optimization evidence was reviewed and retained.

The optimization introduced a composite database index covering:

`(village_id, year_from, year_to, id)`

The historical comparison used the V5 and V6 database migration states with the same benchmark workload and seeded dataset.

### Historical Comparison

The following values represent the mean results of two runs before and two runs after optimization.

| Metric | Before | After | Change |
|---|---:|---:|---:|
| Average latency | 13.35 ms | 9.19 ms | 31.1% reduction |
| P95 latency | 26.87 ms | 16.12 ms | 40.0% reduction |
| P99 latency | 41.13 ms | 59.68 ms | 45.1% increase |
| Throughput | 224.70 req/s | 233.28 req/s | 3.8% increase |
| HTTP failure rate | 0% | 0% | Unchanged |

### Optimization Analysis

The composite index improved average latency, P95 latency, and throughput.

However, P99 latency increased, indicating that the optimization did not improve every performance metric.

Historical query execution evidence also recorded a reduction from 19.602 ms to 4.033 ms for the large timeline page-200 query.

The optimization evidence is historical and was not newly reproduced during the November 27 validation. The new read and write benchmarks are independent validation runs, not a controlled before/after experiment.

### Optimization References

- [P3 Performance Documentation](performance-p3.md)

- [ADR 008 – Historical Timeline Index](adr/008-historical-timeline-index.md)

- [V6 Index Migration](../src/database/migrations/sql/V6__historical_event_timeline_index.sql)

- [Before Run 1](../tests/performance/results/p3-timeline-before-1.json)

- [Before Run 2](../tests/performance/results/p3-timeline-before-2.json)

- [After Run 1](../tests/performance/results/p3-timeline-after-1.json)

- [After Run 2](../tests/performance/results/p3-timeline-after-2.json)

## 8. Security and Database Isolation

The validation runners verified the temporary PostgreSQL cluster and database identity before executing application operations.

The benchmarks used authenticated requests and synthetic test data.

The team write validation confirmed:

- All eight runner validation checks passed.

- The backend process was stopped.

- The k6 runner was stopped.

- The temporary PostgreSQL instance was stopped.

- The owned temporary database directory was removed.

The original application database was not used for benchmark writes.

## 9. Saved Execution Evidence

### Read Benchmark

- [Read Validation Summary](../tests/performance/results/p3-validation-2026-11-27.json)

- [Read Smoke Metrics](../tests/performance/results/p3-smoke-2026-11-27.json)

- [Read Benchmark Metrics](../tests/performance/results/p3-read-2026-11-27.json)

### Team Write Benchmark

- [Write Validation Summary](../tests/performance/results/team-write-validation-2026-11-27.json)

- [Write Benchmark Metrics](../tests/performance/results/team-write-metrics-2026-11-27.json)

### Authenticated Users Benchmark

- [Authenticated Validation Summary](../tests/performance/results/authenticated-read-write-2026-11-27.json)

- [Authenticated k6 Metrics](../tests/performance/results/authenticated-k6-metrics-2026-11-27.json)

## 10. Limitations

- Benchmarks were executed locally using synthetic data.

- The team write workload was a short concurrent benchmark, not a sustained stress or endurance test.

- Selected core business modules were tested rather than every application endpoint.

- The new benchmarks do not establish production performance guarantees.

- Historical optimization results were reviewed but not rerun.

- P99 latency remains an area for further investigation.

## 11. Conclusion

Task 3 performance validation has been completed at the team project level.

A new authenticated k6 write scenario was implemented and successfully executed against the Village, Population, and History modules.

Read and write benchmarks passed their configured thresholds, with zero HTTP failures and 100% successful functional checks.

The results were recorded and analyzed, and existing before/after database optimization evidence was verified and documented.

The validation also confirmed successful cleanup of the isolated testing environment.

**Final Task Status: COMPLETED – PASS.**
