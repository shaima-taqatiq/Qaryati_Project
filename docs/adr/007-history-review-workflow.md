# ADR 007: History Review Workflow

## Status
Accepted

## Context
`historical_overview` and `historical_event` have `data_status`, `verified_by` and `verified_at`, but no endpoint could review them (decision 15 was open). The shared Verification module covers village names and name origins only. Population already has a complete review workflow (ADR 005).

History differs from Population in two ways that matter here:
- An event or overview is a narrative claim, not a numeric one. Two events never "conflict" in a way the system can detect, so there is no group and no derived `DISPUTED` status.
- The overview is one row per village with no DELETE; an event can be deleted and created again.

## Decision
History gets its own review endpoints inside the History module:

- `PATCH /api/v1/villages/{villageId}/history/overview/status`
- `PATCH /api/v1/villages/{villageId}/history/events/{id}/status`

Rules (`HistoryPolicy`, `HistoricalOverviewService`, `HistoricalEventService`):

1. Roles ADMIN and VERIFIER. Body `{ status: VERIFIED | REJECTED, version, reason? }`; `reason` is required for `REJECTED` (`400`).
2. Only `PENDING` or `DISPUTED` records can be reviewed; `VERIFIED` and `REJECTED` return `422`. Nothing sets History to `DISPUTED` automatically; the value is accepted only because it is part of the shared status enum.
3. The reviewer must differ from `created_by` and from `updated_by`, compared with `String()` because bigint ids can arrive as numbers or strings (`422`).
4. The row is locked (`FOR UPDATE`), the version must match (`409`), and the update is also conditional on the version.
5. `VERIFIED` sets `verified_by`/`verified_at`; `REJECTED` leaves them `null`. The version increases.
6. The audit row (`VERIFY` or `REJECT`, with `_meta.operation` and `_meta.reason`) is written in the same transaction; an audit failure rolls the decision back.

Editing:
- Editing the content of a `VERIFIED` record resets it to `PENDING` and clears `verified_by`/`verified_at`.
- A `REJECTED` event cannot be edited (`422`), as in Population; it is deleted (ADMIN) and created again.
- A `REJECTED` overview is sent back to `PENDING` by a content edit (`verified_by`/`verified_at` cleared; the rejection stays in the audit log).
- A content edit sets `updated_by`; creation and review decisions do not.

### `updated_by` (migration V5)
Migration V5 (`AddHistoryUpdatedBy1700000000004`) adds a nullable `updated_by BIGINT REFERENCES app_user(id)` to both tables. It is backfilled from the newest `UPDATE` audit row, so records edited before V5 keep the same independence check. The first implementation read the latest editor from `audit_log` at review time; a column is simpler, is read under the same row lock as the record, and matches `population_record.updated_by`.

## Why History Differs from Population

| | Population | History |
|---|---|---|
| Edit of `VERIFIED` | `422` (frozen until reopened) | Resets to `PENDING` |
| Edit of `REJECTED` | `422` | Event `422`; overview resets to `PENDING` |
| `DISPUTED` | Derived from conflicting claims | Never set automatically |
| Reopen endpoint | Yes | No (the edit is the reopen) |
| Locking | Advisory lock per village and year, then the group | Row lock on the single record |

- **Edit resets `VERIFIED`.** Historical text is improved over time (wording, added detail, corrected years). Freezing it would require a separate reopen step for every correction. Resetting to `PENDING` keeps the rule that published-as-verified text is always text a reviewer approved, and the audit log keeps the verified version.
- **Overview vs event after rejection.** An event is one dated claim from one fixed source: a rejected claim is evidence of what was refused, and a corrected claim is a new record (delete and create), as with population. The overview is a singleton summary per village with no DELETE, rewritten as a whole and allowed to change its source (decision 18); a rewrite after a rejection is a new text, not an edit of the refused one, so it goes back to review. Making it `422` would leave a rejected overview unchangeable through the API.
- **No conflicts.** A population value conflicts with another source's value for the same year; free text has no such comparison, so `DISPUTED` would always be a manual judgement. It is left out rather than half-implemented.
- **Row lock only.** A review touches one row, with no siblings to recalculate, so the advisory-lock protocol of ADR 005 is not needed.

## Alternatives Considered
- **Join `/api/v1/verification`:** that module is owned by another team member and covers names only; extending it would change their code.
- **Freeze `VERIFIED` History like Population:** needs a reopen endpoint and adds a step to every text correction.
- **Read the latest editor from `audit_log`:** works, but couples the review rule to audit contents and costs a second query; replaced by V5.

## Consequences
- History records can become `VERIFIED` or `REJECTED` through the API, with the same independence and audit guarantees as Population.
- The response bodies gain `updatedBy`.

## Evidence
- Unit: `src/history/history.spec.ts`, `src/history/services/historical-event.service.spec.ts`, `src/history/services/historical-overview.service.spec.ts`.
- PostgreSQL (`test/history/history.int-spec.ts`, `--runInBand`): verify; creator and latest editor refused (`422`); reject with reason and audit `_meta`; a rejected overview rewritten back to `PENDING`; edit of a `REJECTED` event refused (`422`); stale version `409`; reject without reason `400` (global `ValidationPipe` settings); EDITOR and VIEWER `403` through the real `RolesGuard`; V5 down/up with backfill.
