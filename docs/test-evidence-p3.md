# P3 Test Evidence (Population, Geography, History)

Only tests that were executed and passed are reported as passed. Counts are from the final regression on 2026-11-01 (after migration V6, ADR 008).

## Unit tests

`npm test` (Jest, all `*.spec.ts` under `src/`): **677 passed, 33 suites** (whole project). `npm run lint`: 0 errors, 1 warning outside P3 (`src/audit/audit.service.spec.ts:49`, `unbound-method`).

P3 suites: Population 244, Geography 244, History 114 (`npm test -- src/population`, `src/geography`, `src/history`). They cover policies, DTO validation (including exact integer parsing and the `dataStatus` filter), controller role metadata and ID pipes, mappers, and services against in-memory fakes, including audit-failure rollback in those fakes.

`npx tsc --noEmit -p tsconfig.json` passes; it type-checks `src/` and `test/`.

## PostgreSQL integration tests

Run one file at a time, by explicit path, against the dedicated `qaryati_test` database:

```
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-geography.json   --runInBand --runTestsByPath test/geography/geography.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-history.json     --runInBand --runTestsByPath test/history/history.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-population.json  --runInBand --runTestsByPath test/population/population-workflow.int-spec.ts
```

| Suite | Tests | Result |
|---|---|---|
| `test/geography/geography.int-spec.ts` | 17 | passed |
| `test/history/history.int-spec.ts` | 17 | passed (includes V5 and V6 down/up) |
| `test/population/population-workflow.int-spec.ts` | 14 | passed |
| `test/population/population-schema.int-spec.ts` | 11 | passed (run last and on its own: undoes V6–V3 and re-applies them) |
| **Total** | **59** | **passed** |

`population-schema.int-spec.ts` rolls migrations back and forward, so it is never part of a pattern run. That is why the population specs are always run by path.

### Concurrency behavior actually tested

Population: a separate connection holds the group's advisory lock; each competing request is observed waiting in `pg_locks` before the lock is released (no timing sleeps).
- Two rival claims verified at once: one `VERIFIED`, the other `409`.
- One record verified and rejected at once: one decision applied, the other `422`; one audit row.
- Two duplicate claims (same source, village, year) created at once: one created, the other `409`.
- DELETE then edit: the edit gets `404`. Edit then DELETE: the DELETE carries the expected version (`?version=n`, required by ADR 005, decision 19); the queued DELETE with the old version gets `409` and the edit survives (test `12b`). *(Corrected 2026-11-27: this line previously said the DELETE succeeds without an expected version, which described the behavior before decision 19.)*

Geography and History (parallel requests):
- Two first location PUTs: one `201`, the other `409`; the winner's row is stored unchanged.
- Two first overview PUTs: one `201`, the other `409`.
- Two parallel nearby-place creates for the same linked village: one created, the other `409`.

Stale versions (`409`), with the row unchanged:
- Population edit, review and reopen.
- Nearby-place replace and delete.
- Location replace.
- Overview replace.
- Event replace and delete.

### Audit rollback actually tested against PostgreSQL

| Operation | What was verified |
|---|---|
| Population create with sibling recalculation | new claim, sibling status change and all audit rows rolled back |
| Population reject with sibling recalculation | review fields, sibling status changes and audit rows rolled back |
| Nearby-place create | no row stored |
| Village location create | no row, no audit row |
| Historical event create | no row stored |

Other audit-rollback cases (history overview create and update, event update and delete, nearby-place update and delete) are covered only by unit tests with in-memory fakes.

### Database isolation and cleanup

- `test/population/helpers/test-database.ts` only connects to a local host and a database whose name ends in `_test`, never the configured application database. It re-checks `current_database()` on the live connection.
- Every suite uses its own fixture prefix (`int-geo-`, `int-hist-`, `int-pop-flow-`). It deletes only those rows before and after the run: no `TRUNCATE`, schema reset or migration rollback.
- After each run, a read-only check confirmed zero fixture rows, no leftover advisory locks and an unchanged migration count (6 after V6; final check: 6 migrations, 0 villages, 0 events, 0 population records, 0 advisory locks, `ix_historical_event_timeline` present).
- Measurement probes and the benchmark seed validation ran in transactions that were always rolled back.

## HTTP-level evidence

The k6 smoke and read runs (`docs/performance-p3.md`) exercised the real API with JWT authentication: 1492 read requests, 0 failures, 100 % checks. Before the runs, manual requests confirmed:
- `401` without a token;
- `403` when a VIEWER attempts a write;
- the Population `dataStatus` filter returns only matching records.

## Not verified

- No HTTP end-to-end test suite exists for P3 endpoints. Guards, global validation and error mapping are covered by unit tests, the k6 checks and the manual requests above.
- Population audit failure during verify, reopen, edit and delete (only create and reject were tested against PostgreSQL).
- Concurrent reopen; concurrent History event edits.
- The deletion of a village with population or history records (the cascade). Only the blocked deletion of a village listed as a nearby place was tested.
- The legacy E2E suite and `population-schema.int-spec.ts` were not run.
