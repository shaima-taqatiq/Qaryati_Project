# ADR 004: Raw SQL for the Historical Event Timeline

## Status
Accepted

## Context
The course requires both an ORM and selected raw SQL. TypeORM is used for every P3 read and write: its entities, repositories and transactions give consistent mapping, auditing and locking.

`GET /api/v1/villages/{villageId}/history/events` returns a village's timeline. The ORM version was a query builder with `getManyAndCount()`, which sends two statements whenever a page is full or not the first page:

```sql
SELECT ... FROM "historical_event" "e" WHERE "e"."village_id" = $1
 ORDER BY "e"."year_from" ASC NULLS LAST, "e"."year_to" ASC NULLS LAST, "e"."id" ASC
 LIMIT 20 OFFSET 0;
SELECT COUNT(1) AS "cnt" FROM "historical_event" "e" WHERE "e"."village_id" = $1;
```

The timeline was selected because it is the most-read P3 list, its ordering rules (nullable years, BCE years, a deterministic tie-breaker) matter to the domain, and the two round trips could be replaced by one statement without changing the API.

## Decision
`HistoricalEventService.findAll` runs one parameterized statement, `TIMELINE_SQL` in `src/history/services/historical-event.service.ts`:

```sql
SELECT t.total, e.id, e.village_id, e.year_from, e.year_to, e.title,
       e.description, e.source_id, e.data_status, e.created_by, e.created_at,
       e.updated_at, e.verified_by, e.verified_at, e.version
  FROM (SELECT count(*) AS total FROM historical_event WHERE village_id = $1) t
  LEFT JOIN LATERAL (
    SELECT * FROM historical_event
     WHERE village_id = $1
     ORDER BY year_from ASC NULLS LAST, year_to ASC NULLS LAST, id ASC
     LIMIT $2 OFFSET $3
  ) e ON true
```

- The count subquery always yields exactly one row, so the `LEFT JOIN LATERAL` returns the total even when the page is past the end; that page contributes a single all-`NULL` row, which the service filters out.
- The village, limit and offset are bound as `$1`–`$3`; nothing is interpolated.
- The village existence check stays behind `VillageFacade` (404 behavior unchanged), and the rows are mapped to the existing response DTO, so the API contract did not change.
- Every other P3 read and all writes remain ORM-based. Raw SQL is used only where it removes a round trip on a hot read.

## Alternatives Considered
- **Keep `getManyAndCount()`:** correct, but two round trips per full page.
- **`count(*) OVER ()` window in the page query:** returns no total for an empty page, and a window over the whole village prevents the top-N sort.
- **Drop the total:** would break the shared pagination contract.

## Evidence
Correctness (executed):
- Unit tests check that the fixed SQL text is passed with bound parameters, the mapping, the total for a page past the end and the empty village.
- PostgreSQL integration tests (`test/history/history.int-spec.ts`) check the order (BCE, undated and ties), pagination, the total past the last page, full column mapping, an empty village, and that a title of `x'); DROP TABLE historical_event; --` round-trips as data while the table remains.
- During measurement the ORM and raw queries returned identical IDs and totals for all three cases below.

Database-level measurements (synthetic data inside a rolled-back transaction on `qaryati_test`: 2000 villages × 25 events plus one 20000-event village; one connection, 300 runs each):

| Case | ORM (page + COUNT) p50 / p95 | Raw SQL p50 / p95 |
|---|---|---|
| Typical village, page 1 | 1.69 / 3.18 ms | 0.82 / 0.94 ms |
| Large village, page 1 | 4.57 / 5.66 ms | 3.54 / 3.93 ms |
| Large village, offset 19000 | 8.83 / 10.92 ms | 7.89 / 9.48 ms |

The server-side work is the same (the raw plan contains both ORM plans; 584 = 292 + 292 shared buffers for the large village); the gain is one round trip instead of two. No ORM version was benchmarked over HTTP, so no HTTP before/after improvement is claimed. The current implementation's HTTP results are in `docs/performance-p3.md`.

## Consequences
- One round trip per timeline page and an exact total for any page.
- The SQL and its row mapping are maintained by hand: a new `historical_event` column must be added to `TIMELINE_SQL` and the mapper. The unit and integration tests catch a missing column in the response.
- Deep pages still cost work proportional to the offset (OFFSET pagination); keyset pagination is listed in `docs/future-refactoring.md`.
