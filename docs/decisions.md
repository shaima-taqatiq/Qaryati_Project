# Project Decisions

## 1. Shared API Error Model

The API uses a shared error response model with an error code, message, request ID, and optional field-level validation details.

Known database conflicts are translated into HTTP conflict responses rather than exposing raw database errors.

**Why:** A consistent error format simplifies API consumption, debugging, and client-side error handling.

## 2. Database Schema Management

The project uses explicit SQL migrations to create and update the database schema. Initial reference data, including governorates, is inserted through a separate seed migration.

TypeORM's `synchronize` option is disabled.

**Why:** Explicit migrations provide controlled, repeatable database changes and reduce the risk of unintended schema modifications.

## 3. Layered Backend Structure

The backend separates responsibilities into modules, controllers, services, DTOs, policies, facades, and mappers.

- Controllers handle HTTP requests and responses.
- Services implement application logic and coordinate data access.
- DTOs validate incoming request data.
- Policies enforce business rules.
- Mappers convert entities into API response objects.
- The VillageFacade exposes a small village-existence contract for other modules.

**Why:** Separation of concerns improves maintainability, testability, and the ability to change one part of the system without unnecessarily affecting others.

## 4. Role-Based Authorization

The project defines ADMIN, EDITOR, VERIFIER, and VIEWER roles. A roles decorator and guard enforce access requirements.

For Village CRUD:
- All authenticated roles can read villages.
- ADMIN and EDITOR can create and update villages.
- Only ADMIN can delete villages.

A temporary header-based authentication mechanism is controlled by the `TEMP_AUTH_ENABLED` configuration flag.

**Why:** Centralized authorization keeps access-control rules consistent. The temporary authentication mechanism supports development and testing, but it is not a replacement for production authentication.

## 5. Village Reference Integrity

A village must reference an existing governorate. If a local authority is supplied, it must exist and belong to the selected governorate.

Invalid business references return HTTP 422. Database uniqueness conflicts return HTTP 409.

**Why:** Validating references at the service and policy layers gives clients clear errors and protects the consistency of village data.

## 6. Immutable Village Slug

The village slug is required during creation and is not accepted as an update field.

**Why:** A stable slug provides a predictable identifier for URLs and external references.

## 7. Optimistic Concurrency for Village Updates

Village updates require a version value. The update succeeds only when the submitted version matches the stored version; successful updates increment the version.

A stale version returns HTTP 409. A missing village returns HTTP 404.

**Why:** Atomic version checks prevent concurrent updates from silently overwriting one another.

## 8. Village Listing and Sorting

Village listing uses a paginated response containing content, page, size, totalElements, and totalPages. Page size is limited to 100. Sorting is restricted to explicitly supported fields and includes a stable ID tie-breaker.

**Why:** Pagination limits response size, while validated sorting avoids unsupported query fields and provides more predictable ordering.

## 9. API Testing

The project uses unit tests for policies, mappers, DTO validation, and service behavior, and end-to-end tests for HTTP responses, authorization, CRUD operations, pagination, and business rules.

**Why:** Testing at multiple levels helps detect logic errors and integration problems before changes are merged.

## 10. Village Names and Name Origins

Village names and name origins are modeled as separate resources linked to a village rather than fields embedded directly in the Village entity.

Village names support a name type, language, historical period, source reference, and data status. Name origins store the meaning and explanation of a village name with a source reference.

**Why:** A village may have multiple names across languages and historical periods, and its name origin may need a separate explanation. Separate resources support this without making the core Village entity harder to maintain.

## 11. Pending Verification and Optimistic Concurrency

New village-name and name-origin records start with `PENDING` status. Updating a verified village name or name origin resets its status to `PENDING` and clears its verification metadata.

Updates require a version value and succeed only if the stored version matches the submitted version. Successful updates increment the version.

**Why:** Changes to previously verified information should be reviewed again. Version checks prevent concurrent edits from silently overwriting each other.

## 12. Source Reference Validation

Village-name and name-origin services validate that the referenced source exists through the `SourceFacade` contract.

**Why:** The facade keeps source-existence checks behind a small interface, reducing direct coupling between village services and source-module implementation details.

## 13. Village Search and Filtering

Village listing supports optional search by Arabic name, English name, and non-rejected alternative village names. Search uses PostgreSQL `ILIKE` for case-insensitive partial matching. The `%`, `_`, and backslash characters in user input are escaped so they are treated as literal characters rather than wildcard patterns.

Alternative names are searched through an `EXISTS` subquery instead of joining the names table into the main result. This avoids duplicate villages when multiple alternative names match.

Optional governorate and local-authority filters are combined with search conditions using `AND`. If a supplied filter ID does not match any village, the API returns an empty paginated result rather than an error.

**Why:** These choices provide flexible search, predictable literal matching, and consistent pagination without duplicate results.

## 14. Population Claims, Status Transitions and Conflicts

A population record is one source's claim for one village and reference year. `PENDING` and `DISPUTED` are derived: an active (non-`REJECTED`) claim is `DISPUTED` while another active claim for the same village and year comes from a different source with a different value, otherwise `PENDING`. Only a reviewer (ADMIN or VERIFIER) sets `VERIFIED` or `REJECTED`, and never on a record they created or last edited. One claim per village and year can be `VERIFIED`; `VERIFIED` records are frozen until reopened, `REJECTED` records are final. `sourceId` and `referenceYear` cannot change after creation. All mutations of one village and year are serialized and fully audited (ADR 005).

**Why:** Conflicting sources are recorded rather than overwritten, and every decision is attributable and reviewable by someone other than its author.

## 15. History Review Workflow

History has its own review endpoints inside the History module, following the population pattern: `PATCH .../history/overview/status` and `PATCH .../history/events/{id}/status` (ADMIN, VERIFIER) set `VERIFIED` or `REJECTED` with the current `version`, a reason for `REJECTED`, a reviewer other than the creator and the latest editor (`updated_by`, migration V5), and an audit row in the same transaction. Editing a `VERIFIED` record resets it to `PENDING`; a `REJECTED` event cannot be edited (`422`), while a rewritten `REJECTED` overview goes back to `PENDING`. History is never `DISPUTED` automatically (ADR 007).

**Why:** History records carry `data_status`, `verified_by` and `verified_at` but could not be reviewed. The shared Verification module covers names only, so History follows the population review rules instead of waiting for it.

## 16. Historical Dates and Provenance

Historical events use whole years (`year_from`, `year_to`, PostgreSQL `INTEGER`) with no month or day. Negative years represent BCE; an event may be undated or have only one bound; `year_to` cannot be earlier than `year_from` (also a database `CHECK`), and years cannot lie in the future. The timeline orders dated events by `year_from`, then `year_to`, with nulls last and `id` as a tie-breaker.

Every overview and event cites exactly one existing source (`source_id NOT NULL`, validated through `SourceFacade`). An event's source is fixed at creation; an overview's source may be replaced, and the previous source stays in the audit log (decision 18). A cited source cannot be deleted while it is referenced (foreign key without `ON DELETE`).

**Limitations:** one source per record; no approximate-date marker (for example "circa"); no convention for a year 0.

**No duplicate rule:** the approved schema and requirements define no uniqueness for historical events (two events may share a title and years), so none is enforced.

## 17. Raw SQL and Index Decisions for P3 Reads

The historical timeline is read with one parameterized raw SQL statement that returns the page and the exact total (ADR 004); every other P3 operation uses TypeORM. A dedicated timeline index was first deferred (ADR 006) and then added in migration V6 after a before/after benchmark (ADR 008).

**Why:** Raw SQL is used where it removes a measured round trip on a hot read; indexes are added only when measurements show a benefit that outweighs their write and storage cost.

## 18. Fixed Sources for Claims and Events; Replaceable Source for the Overview

A population record's `sourceId` and a historical event's `sourceId` cannot change after creation: sending `sourceId` on PUT returns `400` (the field is not part of the update body). A record or event attributed to the wrong source is rejected (population) or deleted (event) and created again with the right one.

The historical overview may change its source on PUT.

**Why:** A population record or an event is a single claim made by a source; the source is part of what the record says, so changing it would silently turn one source's claim into another's. The overview is a narrative summary of a village's history that is rewritten as a whole, so a full replacement with a new source is a new version of the text rather than a re-attributed claim. Every replacement is in the audit log with the old and new source.

## 19. Population DELETE Requires the Expected Version

`DELETE /api/v1/villages/{villageId}/population/{id}?version=n` returns `409` when `version` is stale, like every other population mutation and like Geography and History (ADR 003). Without it, a DELETE queued behind an edit removed a record the deleter had never seen (ADR 005).
