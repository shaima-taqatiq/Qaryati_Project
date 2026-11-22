# ADR 006: Defer the Historical Timeline Index

## Status
Superseded by ADR 008 (the index was added in migration V6 after a focused 50-VU benchmark). Kept for the record.

## Context
The timeline query (ADR 004) filters `historical_event` by `village_id` and orders by `year_from`, `year_to`, `id`. The existing indexes on `historical_event` are `historical_event_pkey` and `idx_historical_event_village (village_id)`. Without an index matching the order, PostgreSQL reads all of a village's events and sorts them.

The candidate was:

```sql
CREATE INDEX ix_historical_event_timeline
    ON historical_event (village_id, year_from, year_to, id);
DROP INDEX idx_historical_event_village;  -- covered by the new prefix
```

## Decision
The index was not created. The timeline uses the existing indexes.

## Evidence
`EXPLAIN (ANALYZE, BUFFERS)` on synthetic data inside a rolled-back transaction on `qaryati_test` (70000 events: 25 per typical village, 20000 in one large village). A first measurement was invalid, because an `UPDATE` in the same transaction made the new index unusable (`indcheckxmin`); the repeated run inserted without updates and confirmed `indcheckxmin = false`.

| Case | Without the index | With the index |
|---|---|---|
| Typical village (25 events), page 1 | 0.07 ms, index scan + quicksort | unchanged |
| Large village, page 1 | 2.7 ms, bitmap scan + top-N sort | 0.05 ms, ordered index scan |
| Large village, offset 19000 | 9.6 ms, full 3.2 MB sort | unchanged (planner still sorts) |
| Index size at 70000 rows | 1.5 MB (`idx_historical_event_village`) | 3.1 MB |

HTTP evidence, k6 read profile against the current schema (`docs/performance-p3.md`): `timeline` p95 11.79 ms, `timeline_big` (the 20000-event village at pages 1, 50 and 500) p95 21.90 ms, all far below the 1000 ms project threshold.

## Alternatives Considered
- **Add the index now:** only villages with thousands of events benefit, and only on early pages.
- **Keyset pagination:** helps deep pages; listed in `docs/future-refactoring.md`.

## Consequences
- No migration, no extra write cost: every event insert, delete or year change would otherwise maintain a wider index (about twice the size of the current one).
- Large villages pay a top-N sort on early pages (a few milliseconds at 20000 events).
- Reconsider when real data contains villages with thousands of events, or when a heavier k6 profile shows `timeline_big` approaching the threshold. Then repeat the measurement on committed data (after `VACUUM ANALYZE`) and add the index in a new migration, replacing `idx_historical_event_village`.
