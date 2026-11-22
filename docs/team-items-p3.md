# P3 Team Items

These issues were found while building P3 (population, geography, history). They sit in other members' code or in shared code, and none of them was changed by P3. Each item lists the evidence and a proposal; the owner decides.

| # | Item | Owner |
|---|---|---|
| 1 | Village DELETE cascades into population and history evidence | P1 |
| 2 | `nearby_village_id` blocks village DELETE | P1 |
| 3 | BIGINT columns typed as `number` in some entities, `string` in others | Team |
| 4 | CHECK violations return 500 | Team |
| 5 | `villages-read.js` k6 script sends no JWT | P1 |
| 6 | Old e2e suites use `x-role` headers | Team |
| 7 | Verification lives in two places | P2 (for awareness) |

## 1. Village DELETE cascades into evidence (P1)

`V1__create_tables.sql`: `population_record`, `historical_event`, `historical_overview` and the other child tables reference `village(id) ON DELETE CASCADE`. An ADMIN `DELETE /api/v1/villages/{id}` therefore silently removes verified population claims and historical events, together with their source links. Only the audit log keeps a record.

**Proposal:** a new migration that changes these foreign keys to `ON DELETE RESTRICT`, at least for the evidence tables (population, history). The global filter already maps `23503` to `409`. Village deletion would then require its evidence to be removed or reviewed first.

## 2. `nearby_village_id` blocks village DELETE (P1)

`nearby_place.nearby_village_id BIGINT REFERENCES village(id)` has no `ON DELETE` rule. Deleting a village that another village lists as a nearby place fails with `23503`, which the filter turns into a generic `409`. `tests/performance/p3-cleanup.sql` has to delete `nearby_place` rows first for this reason.

**Proposal:** choose `ON DELETE SET NULL` (keep the place, drop the link) or keep RESTRICT and return a specific error message. Decide this together with item 1.

## 3. BIGINT parsed as number vs string (team)

All ids are `BIGINT`. The `pg` driver returns BIGINT as a string, but the entities disagree. In `village.entity.ts`, `governorate.entity.ts` and `local-authority.entity.ts`, ids are typed `number`. In `village-name.entity.ts`, `name-origin.entity.ts`, `audit-log.entity.ts` and the P3 entities, they are `string`. A `number`-typed field actually holds a string at runtime, so `===` comparisons and JSON output differ between modules.

**Proposal:** agree on one convention. P3 uses `string` in entities and converts at the API boundary with exact safe-integer parsing (`src/common/utils/safe-integer.ts`).

## 4. CHECK violations return 500 (team)

`src/common/filters/http-exception.filter.ts` maps `23505` to `409` and `23503` to `409`; every other database error becomes `500`. A `23514` (check_violation) caused by bad input therefore reaches the client as `Internal server error`. P3 validates its inputs before the database (`src/common/errors/db-errors.ts`), but other modules rely on the filter.

**Proposal:** map `23514` (and possibly `23502` not_null_violation) to `422`/`400` in the shared filter, without exposing the constraint name.

## 5. `villages-read.js` sends no JWT (P1)

`tests/performance/villages-read.js` calls `GET http://localhost:3000/api/v1/villages` without an `Authorization` header. Now that the JWT guard is global, every request returns `401` and the `status is 200` check fails. The script measures nothing.

**Proposal:** log in once in `setup()` and send the bearer token, as `tests/performance/p3-read.js` does.

## 6. Old e2e suites use `x-role` headers (team)

`test/village.e2e-spec.ts`, `test/village-crud.e2e-spec.ts` and `test/village-names.e2e-spec.ts` authenticate with `.set('x-role', ...)`. Authentication is now JWT-based, so these requests are rejected and `npm run test:e2e` no longer reflects the API.

**Proposal:** add a shared helper that creates a test user and logs in for a token, and use it in these suites.

## 7. Verification lives in two places (P2, for awareness)

Village names and name origins are reviewed through `VerificationController` (`PATCH /api/v1/verification/village-names/{id}/status`, `.../name-origins/{id}/status`). Population and history are reviewed on their own resources (`PATCH .../population/{id}/status`, `.../history/overview/status`, `.../history/events/{id}/status`; ADR 005 and ADR 007), because their review rules (group recompute, locking, versions) live in those modules. Clients need to know both patterns, and `docs/api-reference.md` documents both. No change is requested.
