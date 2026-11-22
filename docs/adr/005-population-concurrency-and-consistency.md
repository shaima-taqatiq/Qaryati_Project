# ADR 005: Population Concurrency and Consistency

## Status
Accepted

## Context
A population record is one source's claim for one village and reference year. Its status depends on the other claims for the same village and year (the group):

- Two active (non-`REJECTED`) claims conflict when they come from different sources and give different values.
- `PENDING` and `DISPUTED` are derived from the group; only a reviewer sets `VERIFIED` or `REJECTED`.
- At most one claim per village and year can be `VERIFIED`, and one source can make only one active claim per village and year.

Every create, edit, review, reopen and delete can therefore change several rows. Version checks on a single row (ADR 003) cannot prevent two concurrent requests from deriving statuses from the same stale group.

## Decision
All population mutations go through `PopulationGroupService` (`src/population/services/population-group.service.ts`) and follow one protocol inside one transaction:

1. For an id-addressed operation, read the record's `(village_id, reference_year)` without a lock. This is safe because neither value can change.
2. Take `pg_advisory_xact_lock(village_id, reference_year)`, which serializes all mutations of the group and is released at commit or rollback.
3. Load the whole group with row locks (`FOR UPDATE`) and re-find the target. A record deleted in the meantime returns `404`.
4. Apply the policy checks (`PopulationPolicy`) and the expected `version` (`409` when stale). Every mutation, DELETE included (`?version=n`), carries the version.
5. Write the target, then recalculate the siblings' `PENDING`/`DISPUTED` statuses as a set.
6. Write an audit row for the target and one per recalculated sibling (`RECOMPUTE`), in the same transaction.

Every mutation acquires locks in this order (advisory lock, then rows), so they cannot deadlock against each other.

Database constraints back the rules:
- `ux_population_village_year_source` (one active claim per source, village and year; `WHERE data_status <> 'REJECTED'`).
- `ux_population_one_verified_per_year` (`WHERE data_status = 'VERIFIED'`).
- `CHECK`s on the value, year and date.

Review rules:
- Only `PENDING`/`DISPUTED` records can be reviewed.
- The reviewer must differ from the creator and from the latest substantive editor (`updated_by`).
- `REJECTED` requires a reason.
- A verification keeps competing claims `DISPUTED`; a rejection returns claims that no longer conflict to `PENDING`.
- `VERIFIED` records are frozen until reopened. Reopening clears `verified_by`/`verified_at`, keeps the last review fields and records the actor and reason in the audit log.
- `sourceId` and `referenceYear` are immutable after creation; a wrong claim is rejected and created again.

## Alternatives Considered
- **Row version checks only:** cannot protect derived sibling statuses or the one-verified rule against concurrent writers.
- **Serializable isolation:** would protect the group but makes clients retry on serialization failures throughout the module.
- **A table-level lock:** would serialize unrelated villages.

## Evidence
Executed against PostgreSQL (`test/population/population-workflow.int-spec.ts`, 14 tests, three consecutive passing runs):
- Concurrency tests hold the group's advisory lock on a separate connection, observe the competing requests waiting in `pg_locks`, then release it:
  - two rival claims verified at once: one `VERIFIED`, the other `409`;
  - one record verified and rejected at once: one decision, the other `422`;
  - two duplicate claims created at once: one created, the other `409`;
  - DELETE racing an edit, in both orders: DELETE first, the edit gets `404`; edit first, the DELETE queued with the old version gets `409` and the edit survives.
- Self-review, reopen and re-verify, stale versions, the one-verified index and set-based recalculation.
- An audit write failure on create and on reject rolls back the mutation, the sibling recalculation and all audit rows.

## Consequences
- Mutations of one village and year are serialized; different groups never wait for each other.
- Status changes are consistent and fully audited.
- DELETE requires the expected version (decision 19). Before this change a DELETE queued behind an edit removed the edited record; the edit-then-delete test now shows `409` instead.
- The advisory lock uses the `(int, int)` form, so village IDs above 2147483647 would fail.
