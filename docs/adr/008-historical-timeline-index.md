# ADR 008: Add the Historical Timeline Index

## Status
Accepted. Supersedes ADR 006.

## Context
The timeline (ADR 004) filters `historical_event` by `village_id` and orders by `year_from`, `year_to` (both `ASC NULLS LAST`) and `id`. With only `idx_historical_event_village (village_id)`, PostgreSQL read all of a village's events and sorted them on every request. ADR 006 deferred an index because the k6 read profile (10 VUs) showed the 20000-event village at about 22 ms p95.

A focused timeline benchmark (`tests/performance/p3-timeline.js`, 10 → 50 VUs, pages 1, 50 and 200 of the 20000-event village plus typical villages) located the cost in the database. `EXPLAIN (ANALYZE, BUFFERS)` showed a sequential scan plus a top-N sort of 20000 rows for every page, growing with the offset: 9.35 ms at page 1, 19.60 ms at page 200.

## Decision
Migration V6 (`AddHistoricalEventTimelineIndex1700000000005`):

```sql
CREATE INDEX ix_historical_event_timeline
    ON historical_event (village_id, year_from, year_to, id);
DROP INDEX idx_historical_event_village;
```

- The B-tree default order (`ASC NULLS LAST`) equals the timeline order, so the planner reads a page in index order without sorting.
- The `village_id` prefix serves every lookup of the dropped index.
- Down recreates `idx_historical_event_village` and drops the new index.
- No query or API change.

## Evidence
Full data: `docs/performance-p3.md`, section "Timeline optimization (ADR 008)". Everything ran on `qaryati_test` with the same seeded dataset, script, build and port. Sequence: before, after, before, after; V6 was migrated down and up with the real migration classes.

- **Plan:** without any plan forcing, the planner uses `ix_historical_event_timeline` on pages 1, 50 and 200. The sort disappears, and execution drops from 9.35 / 12.41 / 19.60 ms to 2.52 / 2.78 / 4.03 ms.
- **HTTP, mean of two runs per side:** the big-village p50 roughly halves on every page, and p95 falls by 37–45 %. Typical villages are unchanged, within noise.

  | Big village | p50 before → after | p95 before → after |
  |---|---|---|
  | Page 1 | 15.09 → 7.28 ms | 26.26 → 16.57 ms |
  | Page 50 | 16.29 → 7.68 ms | 28.07 → 16.74 ms |
  | Page 200 | 20.03 → 8.77 ms | 33.45 → 18.38 ms |

- **Errors and thresholds:** 0 % errors and all thresholds passed in all four runs. Run-to-run variance is about 15–20 %. One after-run had a p99 artifact caused by dead tuples from the write test, explained in the performance document.
- **Write cost:** 1000 rolled-back inserts took 37.9 ms with the index and 38.6 ms without it. That difference is within noise.
- **Size:** 1120 kB against 192 kB at 25000 rows. The old single-column index benefits from B-tree deduplication; the composite one cannot.

## Why ADR 006's reasons no longer hold
- ADR 006 found the gain limited to early pages. Under the heavier profile, pages 50 and 200 also improve, because reading `OFFSET + 20` index entries is cheaper than sorting 20000 rows.
- ADR 006's measured write cost was a concern; the insert test shows no measurable difference. The extra space (about 1 MB per 25000 events) is accepted.

## Alternatives Considered
- **Keep deferring (ADR 006):** leaves a cost that grows with village size and page depth.
- **Keyset pagination:** solves deep pages fully, but replaces `page`/`totalPages` (a breaking API change); kept in `docs/future-refactoring.md`.
- **Drop or cache the exact count:** the count is now the largest remaining cost (about 2–2.6 ms for 20000 events), but `totalElements` is part of the API contract. It is a separate decision.

## Consequences
- Big-village timeline pages no longer sort, and latency no longer grows steeply with the page number.
- About 6× more index space on `historical_event`. Event inserts, deletes and year changes maintain a wider index.
- The count still reads every row of the village, and very deep offsets still read `OFFSET + 20` entries. The planner may prefer a sort again at extreme offsets.
- The evidence comes from a skewed synthetic dataset on a single machine. Re-measure if real villages reach thousands of events.
