# Verification data integrity and concurrency

Scope: VillageName and NameOrigin verification operations. No schema, shared PostgreSQL parser, teammate entity, authentication or state-transition change.

## Reproduced defect

The production PostgreSQL BIGINT-to-Number parser was explicitly active in an isolated database. Adjacent target IDs `9007199254740992` and `9007199254740993` were inserted using SQL parameters. The requested ID was the second one.

- Before the fix, VillageName review failed with PostgreSQL `23505`; the transaction rolled back and neither record changed.
- Before the fix, NameOrigin review returned the rounded first ID, changed the first record to VERIFIED and left the requested second record PENDING. Audit incorrectly identified the second record.
- The correct-behavior regression assertions failed for both operations before the production change. No shared database was used.

## Narrow correction

`VerificationService` still opens one transaction and takes a pessimistic write lock. Its explicit projection casts identity and foreign-key fields to text **in PostgreSQL**, before hydration can round them. The update uses the original validated path string as a bound parameter and updates only dataStatus, verifiedBy, verifiedAt, updatedAt and version. It never passes a hydrated entity identity to `save`.

Version increments once inside SQL. The update returns the stored version and updatedAt. Other content, relationships and creation metadata are not rewritten. Audit insertion uses the same transaction manager and exact path ID. Errors propagate to the existing exception filter.

## Compatibility

Routes, request bodies, statuses, response property names and state transitions are unchanged. Identity fields in these two responses now consistently use exact decimal strings. The existing OpenAPI DatabaseId/NullableDatabaseId schemas already allow strings as well as numbers, so no schema widening is required. Response examples were aligned. Clients should treat IDs as opaque values; a client assuming numeric-only IDs contrary to that existing union may need adjustment. Version retains the existing representation and SQL increment behavior.

## Deterministic PostgreSQL tests

The adjacent-ID regressions test both target types under the Number parser. A textual JSONB snapshot proves every neighboring field is unchanged and all non-review fields of the intended target remain identical. The requested row, returned ID and Audit entity ID must agree.

For each operation, two real HTTP requests use independently authenticated ADMIN and VERIFIER actors. A third database connection first holds the row lock. Tests observe two distinct blocked PostgreSQL backend PIDs through the recursive pg_blocking_pids wait graph before releasing that lock. Both conflicting and identical decisions must produce exactly one 200 and one 409, one version increment and one matching Audit row. No arbitrary sleep or assumed request order is used.

For rollback/recovery, the first request pauses inside Audit while holding the row lock. After an independent second request is observed waiting, the first inserts a real Audit row and deliberately encounters a real foreign-key failure. Its decision and Audit row roll back. The waiting request then reviews the still-PENDING record successfully; only its decision, Request ID and Audit row commit. Existing standalone PostgreSQL rollback tests also prove that a failed decision leaves the record unchanged.

The wait-observation deadline is a failure bound, not evidence of synchronization. The first harness iteration observed only direct blockers and failed four concurrency checks; it was corrected to observe the full blocker graph. No application weakening was used to fix that test setup.

## Evidence and limits

Current commands, counts, reproduction observations, cleanup results and source hashes are stored separately in [validation-summary.json](evidence/verification-integrity/validation-summary.json). Historical evidence remains unchanged.

Locks can make contenders wait. This does not add idempotency keys, expectedVersion, distributed retries, SERIALIZABLE isolation, or approval bound to a UI snapshot. It does not repair other modules' BIGINT projections or change their response contracts. The existing global representation of very large version counters is unchanged; version increments themselves happen in PostgreSQL. Browser checks use disposable Chrome/local HTTPS, not production certificates or proxies.
