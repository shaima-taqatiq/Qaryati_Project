# Qaryati API Reference — P1

## Team OpenAPI reference

Open [Swagger UI](http://localhost:3000/api/docs) on the local backend, or download the [served JSON](http://localhost:3000/api/docs/openapi.json). The [team contract](qaryati.openapi.json) includes 84 of 84 registered HTTP operations, with zero missing and zero extra. The application root, governorates and local authorities use unprefixed routes. The UI uses same-origin requests, local assets and per-operation authentication settings. Try It Out omits cookies and does not persist authorization.

The deterministic generation check and all 17 focused contract tests passed. All 12 module specifications and the unified JSON validated against the repository’s OpenAPI 3.0 meta-schema. The default Jest run passed 1,745 tests across 73 suites, including 15 Swagger tests. The TypeScript check and Nest build passed. A database-free Nest listener using the **compiled** Swagger middleware returned HTTP 200 for the UI, the exact generated JSON and the initialization script.

Two additional HTTP E2E suites (Sources and Cultural Elements) failed during test-module initialization: 151 cases failed before endpoint assertions because their JWT guard fixtures do not provide AccessTokenService. These results establish documentation coverage and serving behavior. PostgreSQL-backed API behavior and browser interaction were outside this verification run.

## 1. Overview

This document describes the Village Identity and Administration API implemented by P1.

The endpoints documented here reflect the current controller routes. Authentication and authorization depend on the application's configured guards and role handling.

## Village location candidates (P4)

`GET /api/v1/villages/{villageId}/location/candidates` accepts a positive safe integer village ID and a bearer JWT for an enabled ADMIN, EDITOR, VERIFIER, or VIEWER. The server builds the search from stored village and governorate names. There are no query parameters or request body. [OpenAPI contract](./geocoding.openapi.json)

A successful lookup returns up to three candidates in provider order. Display the attribution text as a link to the returned attribution URL alongside the candidates. Example response with synthetic coordinates:

```json
{
  "villageId": 7,
  "provider": "nominatim",
  "attribution": {
    "text": "© OpenStreetMap contributors",
    "url": "https://www.openstreetmap.org/copyright"
  },
  "candidates": [
    {
      "label": "Example village, Example district",
      "latitude": 31.5,
      "longitude": 35.2
    }
  ]
}
```

A genuine no-match returns HTTP 200 with the same metadata and `"candidates": []`. This read-only operation leaves saved coordinates, location version, provenance and audit records untouched.

| HTTP | Error code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid village ID |
| 401 | `UNAUTHORIZED` | Missing or invalid JWT, or disabled account |
| 404 | `RESOURCE_NOT_FOUND` | Village does not exist |
| 503 | `EXTERNAL_SERVICE_UNAVAILABLE` | Provider disabled, lookup deadline exceeded, queue full, or uncached upstream failure or cooldown |

**Configuration.** An empty `NOMINATIM_SEARCH_URL` disables geocoding. To enable it, set the search endpoint and an identifying `NOMINATIM_USER_AGENT`. `NOMINATIM_LANGUAGE` accepts `ar` (default) or `en`. The public service also requires `NOMINATIM_ALLOW_PUBLIC=true`. The default budget is 3 seconds per attempt and 7 seconds overall, with up to two attempts. Matches are cached for 24 hours and empty results for 5 minutes. Multiple application instances require a shared limiter and cooldown or a centralized worker. [All settings and defaults](../.env.example)

## 2. Pagination and Sorting

Paginated endpoints accept:

| Parameter | Type | Default | Constraints |
|---|---|---|---|
| `page` | Integer | `1` | Minimum `1` |
| `size` | Integer | `20` | From `1` to `100` |
| `sort` | String | `createdAt,desc` | Supported fields: `createdAt`, `nameAr`, `nameEn`; direction: `asc` or `desc` |

For villages, the supported format is `field,direction`. The supported fields are `createdAt`, `nameAr`, and `nameEn`. An ID ascending tie-breaker is always added.

Paginated responses use the following structure:

- `content`: returned records
- `page`: current page
- `size`: requested page size
- `totalElements`: total matching records
- `totalPages`: total number of pages

Village sorting is restricted to supported fields, with an ID tie-breaker for deterministic ordering.

## 3. Villages

Base path: `/api/v1/villages`

| Method | Path | Description | Roles declared on endpoint |
|---|---|---|---|
| GET | `/api/v1/villages` | List, search, filter, sort, and paginate villages | ADMIN, EDITOR, VERIFIER, VIEWER |
| GET | `/api/v1/villages/{id}` | Retrieve one village | ADMIN, EDITOR, VERIFIER, VIEWER |
| POST | `/api/v1/villages` | Create a village | ADMIN, EDITOR |
| PUT | `/api/v1/villages/{id}` | Update a village | ADMIN, EDITOR |
| DELETE | `/api/v1/villages/{id}` | Delete a village | ADMIN |

### List query parameters

In addition to pagination and sorting:

| Parameter | Type | Description |
|---|---|---|
| `search` | String | Searches village names; maximum 100 characters |
| `governorateId` | Integer | Filter by governorate ID; minimum `1` |
| `localAuthorityId` | Integer | Filter by local authority ID; minimum `1` |

Whitespace-only `search` values are ignored. Search supports Arabic and English names, including eligible alternative village names.

### Create village request

| Field | Type | Constraints |
|---|---|---|
| `slug` | String | Maximum 120 characters; lowercase URL-safe format using letters, digits, and hyphens |
| `nameAr` | String | Maximum 150 characters |
| `nameEn` | String | Optional; maximum 150 characters |
| `governorateId` | Integer | Required; minimum `1` |
| `localAuthorityId` | Integer | Optional; minimum `1` |

The service validates referenced administrative records and their relationship. A local authority must belong to the selected governorate.

Successful creation returns a `Location` header pointing to the created village.

### Update village request

| Field | Type | Constraints |
|---|---|---|
| `nameAr` | String | Maximum 150 characters |
| `nameEn` | String or null | Optional; maximum 150 characters |
| `governorateId` | Integer | Required; minimum `1` |
| `localAuthorityId` | Integer or null | Optional; minimum `1` when provided |
| `version` | Integer | Required; minimum `0` |

The slug is not part of the update DTO. The version field supports optimistic concurrency checks.

Successful deletion returns HTTP `204 No Content`.

## 4. Village Names

Base path: `/api/v1/villages/{villageId}/names`

| Method | Path | Description | Roles declared on endpoint |
|---|---|---|---|
| GET | `/api/v1/villages/{villageId}/names` | List names for a village | ADMIN, EDITOR, VERIFIER, VIEWER |
| POST | `/api/v1/villages/{villageId}/names` | Add a name | ADMIN, EDITOR |
| PUT | `/api/v1/villages/{villageId}/names/{nameId}` | Update a name | ADMIN, EDITOR |
| DELETE | `/api/v1/villages/{villageId}/names/{nameId}` | Delete a name | ADMIN |

### List query parameters

Supports `page` and `size`. Results use ascending ID order. The DTO accepts `sort` but the service ignores it. The controller declares `nameType` and `dataStatus` separately; the global query whitelist rejects both with HTTP 400 because PageQueryDto omits them.

`nameType` values:
- `SPELLING`
- `TRANSLITERATION`
- `FORMER`
- `HISTORICAL`

`dataStatus` values:
- `PENDING`
- `VERIFIED`
- `DISPUTED`
- `REJECTED`

### Create village-name request

| Field | Type | Constraints |
|---|---|---|
| `name` | String | Required, non-empty, maximum 150 characters |
| `language` | String | Optional; maximum 10 characters |
| `nameType` | Enum | Required; one of the documented `NameType` values |
| `periodFrom` | Integer | Optional |
| `periodTo` | Integer | Optional |
| `sourceId` | Integer | Required; minimum `1` |

### Update village-name request

| Field | Type | Constraints |
|---|---|---|
| `version` | Integer | Required; minimum `0` |
| `name` | String | Optional, non-empty when provided; maximum 150 characters |
| `language` | String | Optional; maximum 10 characters |
| `nameType` | Enum | Optional |
| `periodFrom` | Integer or null | Optional |
| `periodTo` | Integer or null | Optional |
| `sourceId` | Integer | Optional; minimum `1` |

Successful creation returns a `Location` header. Successful deletion returns HTTP `204 No Content`.

## 5. Name Origins

Base path: `/api/v1/villages/{villageId}/name-origins`

| Method | Path | Description | Roles declared on endpoint |
|---|---|---|---|
| GET | `/api/v1/villages/{villageId}/name-origins` | List name origins | ADMIN, EDITOR, VERIFIER, VIEWER |
| POST | `/api/v1/villages/{villageId}/name-origins` | Create a name origin | ADMIN, EDITOR |
| PUT | `/api/v1/villages/{villageId}/name-origins/{id}` | Update a name origin | ADMIN, EDITOR |

### List query parameters

Supports `page` and `size`, with fixed ascending ID order. The DTO accepts `sort` but the service ignores it. The separate `dataStatus` filter is absent from PageQueryDto and the global whitelist rejects it with HTTP 400.

### Create name-origin request

| Field | Type | Constraints |
|---|---|---|
| `meaning` | String | Required, non-empty |
| `explanation` | String | Optional |
| `sourceId` | Integer | Required; minimum `1` |

### Update name-origin request

| Field | Type | Constraints |
|---|---|---|
| `version` | Integer | Required; minimum `0` |
| `meaning` | String | Optional, non-empty when provided |
| `explanation` | String | Optional |
| `sourceId` | Integer | Optional; minimum `1` |

Successful creation returns a `Location` header.

## 6. Governorates

Current controller base path: `/governorates`

| Method | Path | Description | Roles declared on endpoint |
|---|---|---|---|
| GET | `/governorates` | List governorates | No method-level role decorator |
| GET | `/governorates/{id}` | Retrieve one governorate | No method-level role decorator |
| POST | `/governorates` | Create a governorate | ADMIN |
| PUT | `/governorates/{id}` | Update a governorate | ADMIN |

The create DTO requires `nameAr` and `nameEn`, both non-empty strings with a maximum length of 100 characters. Update fields are derived from the create DTO using `PartialType`.

## 7. Local Authorities

Current controller base path: `/local-authorities`

| Method | Path | Description | Roles declared on endpoint |
|---|---|---|---|
| GET | `/local-authorities` | List local authorities | No method-level role decorator |
| GET | `/local-authorities/{id}` | Retrieve one local authority | No method-level role decorator |
| POST | `/local-authorities` | Create a local authority | ADMIN |
| PUT | `/local-authorities/{id}` | Update a local authority | ADMIN |

The list endpoint accepts an optional `governorateId` query parameter.

### Create local-authority request

| Field | Type | Constraints |
|---|---|---|
| `governorateId` | Integer | Required |
| `nameAr` | String | Required, non-empty; maximum 150 characters |
| `nameEn` | String | Optional; maximum 150 characters |
| `authorityType` | String | Required; one of `MUNICIPALITY`, `VILLAGE_COUNCIL`, `JOINT_COUNCIL`, `OTHER` |

Update fields are derived from the create DTO using `PartialType`.

## 8. HTTP and Validation Notes

- Route IDs are parsed as integers.
- DTO validation is applied through the application's global validation pipeline.
- The shared error model is documented in `docs/error-model.md`.
- Village updates use version-based optimistic concurrency.
- The roles shown above are endpoint-level declarations; global guards and authentication configuration also affect access.
- This reference documents controller routes, not a guarantee that every route is publicly accessible.

## 9. Consistency Note

Village, village-name, and name-origin routes use the `/api/v1` prefix. Governorate and local-authority routes currently do not.

The team should decide whether to add the same version prefix to those administrative routes and update this document after the implementation is agreed upon.

## 10. Geography

Geography has no verification workflow: `village_location` and `nearby_place` have no `data_status` or source reference in the approved schema. Every change is recorded in the audit log.

### Village location

`/api/v1/villages/{villageId}/location`

| Method | Roles | Description |
|---|---|---|
| GET | all | The village location. `404` when the village has none yet. |
| PUT | ADMIN, EDITOR | Creates the location (`201`) or replaces it (`200`). There is no DELETE. |

PUT body (all fields optional; an omitted field is stored as `null`):

```json
{ "version": 1, "latitude": 31.904123, "longitude": 35.204456,
  "description": "On a ridge", "elevationM": 550.5, "areaKm2": 12.345 }
```

- **Create or update:** omit `version` when no location exists. Once it exists, `version` is required and must match, otherwise `409`. Two simultaneous first PUTs: one gets `201`, the other `409`.
- **Full replacement:** unlike the population PUT, which merges (an omitted field is unchanged), this PUT replaces every editable field. Send the complete state.
- **No-op:** sending the stored values returns `200` unchanged (no version bump, no audit row).
- **Validation (400):** `latitude` and `longitude` are set together or both omitted; latitude -90..90 and longitude -180..180 (6 decimals); `elevationM` -500..9000 (2 decimals); `areaKm2` 0..999999.999 (3 decimals); `description` up to 5000 characters.
- `geocodeProvider` and `geocodedAt` are read-only (reserved for the geocoding integration); sending them returns `400`. Changing the coordinates through PUT clears both, because the new coordinates no longer come from the geocoder.

### Nearby places

`/api/v1/villages/{villageId}/nearby-places`

| Method | Path | Roles | Description |
|---|---|---|---|
| GET | (collection) | all | Page of places (`?page&size`), ordered by distance (unknown distances last), then name. |
| GET | `/{id}` | all | One place. |
| POST | (collection) | ADMIN, EDITOR | Creates a place (`201`). |
| PUT | `/{id}` | ADMIN, EDITOR | Full replacement; `version` required. |
| DELETE | `/{id}?version=n` | ADMIN | Deletes (`204`); `version` required. |

POST body (PUT adds `version`):

```json
{ "name": "Nablus", "placeType": "CITY", "nearbyVillageId": null,
  "distanceKm": 12.5, "direction": "NE" }
```

- `name` is required (trimmed, up to 150 characters). `placeType` is `VILLAGE` or `CITY`. `direction` is one of `N, NE, E, SE, S, SW, W, NW`. `distanceKm` is 0..99999.99.
- `nearbyVillageId` (optional) must reference an existing village (`422` otherwise), must differ from the owning village (`422`), and requires `placeType = VILLAGE` (`422`).
- **Duplicates (`409`):** the same linked village, or the same name (ignoring case) and type, can be listed once per village. This is enforced by unique indexes, so concurrent requests cannot create duplicates.
- **Concurrency:** PUT and DELETE return `409` when `version` is stale (ADR 003). Relations are not symmetric: listing B for A does not list A for B.
- A village that another village lists as nearby cannot be deleted (`409`), because `nearby_village_id` has no `ON DELETE` action.

## 11. Population

`/api/v1/villages/{villageId}/population`

Population records are historical claims: one value for one village and reference year, taken from one source. Several sources may claim different values for the same village and year. Conflict handling, review and locking are described in ADR 005.

| Method | Path | Roles | Success | Description |
|---|---|---|---|---|
| GET | (collection) | ADMIN, EDITOR, VERIFIER, VIEWER | `200` | Page of records, newest reference year first. |
| POST | (collection) | ADMIN, EDITOR | `201` | Creates a claim. |
| PUT | `/{id}` | ADMIN, EDITOR | `200` | Edits the value, date or note (merge). |
| PATCH | `/{id}/status` | ADMIN, VERIFIER | `200` | Review decision: `VERIFIED` or `REJECTED`. |
| POST | `/{id}/reopen` | ADMIN, VERIFIER | `200` | Withdraws an approval. |
| DELETE | `/{id}?version=n` | ADMIN | `204` | Deletes a `PENDING` or `DISPUTED` record; `version` required. |

There is no single-record GET. Route IDs are parsed with `ParseIntPipe` (`400` when not an integer).

### List query parameters

| Parameter | Type | Default | Constraints |
|---|---|---|---|
| `page` | Integer | `1` | Minimum `1` |
| `size` | Integer | `20` | From `1` to `100` |
| `dataStatus` | String | none | One of `PENDING`, `VERIFIED`, `DISPUTED`, `REJECTED` |
| `sort` | String | none | Accepted for compatibility but ignored |

Order is fixed: `reference_year` descending, then `id` ascending. An unknown query parameter or an invalid `dataStatus` returns `400`. A missing village returns `404`.

### Create request

```json
{ "populationValue": 1500, "referenceYear": 1945, "referenceDate": "1945-06-30",
  "sourceId": 3, "note": "Village Statistics 1945" }
```

| Field | Rules |
|---|---|
| `populationValue` | Required integer, 0 to 2147483647 (PostgreSQL `INTEGER`) |
| `referenceYear` | Required integer; 1800 to the current year (`422` outside) |
| `referenceDate` | Optional `YYYY-MM-DD`; its year must equal `referenceYear` (`422`) |
| `sourceId` | Required positive safe integer; the source must exist (`422`) |
| `note` | Optional string, at most 5000 characters |

Integer fields accept JSON numbers or plain digit strings (`"1945"`). Booleans, blank strings, hexadecimal, exponent and fractional forms are rejected with `400`.

A claim from the same source for the same village and year returns `409`, unless the earlier claim is `REJECTED`. A partial unique index enforces the same rule in the database.

The new record is `PENDING`, or `DISPUTED` when another active (non-`REJECTED`) claim for that village and year comes from a different source with a different value. Sibling records are recalculated in the same transaction.

### Edit request

```json
{ "version": 2, "populationValue": 1520, "referenceDate": null, "note": "corrected" }
```

- `version` is required and must match (`409` otherwise).
- Omitted fields are unchanged. `null` clears `referenceDate` or `note`; for `populationValue`, `null` means unchanged.
- `sourceId` and `referenceYear` identify the claim and cannot change: sending either returns `400`. A wrong source or year is corrected by rejecting the record and creating a new one.
- Only `PENDING` and `DISPUTED` records can be edited. `VERIFIED` records are frozen until reopened, and `REJECTED` records are final (`422`).
- The editor is recorded as `updatedBy`. The record and its siblings are recalculated (`PENDING` or `DISPUTED`).
- Sending the stored values returns `200` unchanged (no version bump, no audit row).

### Review request

```json
{ "status": "REJECTED", "version": 3, "reason": "Wrong census page" }
```

- `status` is `VERIFIED` or `REJECTED`. `PENDING` and `DISPUTED` are derived and never set by a client.
- `reason` is required for `REJECTED`, optional for `VERIFIED`, never blank, and at most 1000 characters.
- Only `PENDING` or `DISPUTED` records can be reviewed (`422` for `VERIFIED` or `REJECTED`).
- The reviewer must be neither the creator nor the latest editor (`422`).
- Only one record per village and year can be `VERIFIED` (`409`). A partial unique index backs this rule.
- `VERIFIED` sets `verifiedBy` and `verifiedAt`. Either decision sets `reviewedBy`, `reviewedAt` and `reviewReason`.
- Siblings are only recalculated, never reviewed. After a verification, competing claims stay `DISPUTED`. After a rejection, claims that no longer conflict return to `PENDING`.

### Reopen request

```json
{ "version": 4, "reason": "Transcription error in the source" }
```

- Only a `VERIFIED` record can be reopened (`422`). `version` must match (`409`). `reason` is required.
- The record becomes `PENDING` or `DISPUTED` and `verifiedBy`/`verifiedAt` are cleared. The last review (`reviewedBy`, `reviewedAt`, `reviewReason`) stays on the record. The reopening actor and reason are recorded in the audit log.

### Delete

- Only `PENDING` and `DISPUTED` records can be deleted (`422` otherwise). Siblings are recalculated.
- `version` (query string) is required and must match (`400` when missing or invalid, `409` when stale).

### Response

`id`, `villageId`, `populationValue`, `referenceYear`, `referenceDate`, `sourceId`, `note`, `dataStatus`, `createdBy`, `createdAt`, `updatedAt`, `verifiedBy`, `verifiedAt`, `updatedBy`, `reviewedBy`, `reviewedAt`, `reviewReason`, `version`. IDs are strings.

### Errors

| Status | Code | When |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Invalid body, query or route ID; immutable or unknown fields |
| `404` | `RESOURCE_NOT_FOUND` | Missing village, or a record that does not exist in this village |
| `409` | `CONFLICT` | Stale `version` (edit, review, reopen, delete), duplicate claim, second `VERIFIED` record |
| `422` | `BUSINESS_RULE_VIOLATION` | Year or date rule, missing source, edit or delete of a frozen record, review rule, self-review |

Every change writes an audit row (`CREATE`, `UPDATE`, `VERIFY`, `REJECT`, `DELETE`) in the same transaction; automatic recalculations are recorded as `UPDATE` rows with operation `RECOMPUTE`.

## 12. History

Each village has at most one historical overview and any number of historical events. Every overview and event cites one source.

### Historical overview

`/api/v1/villages/{villageId}/history/overview`

| Method | Roles | Success | Description |
|---|---|---|---|
| GET | ADMIN, EDITOR, VERIFIER, VIEWER | `200` | The overview. `404` when the village has none yet. |
| PUT | ADMIN, EDITOR | `201` / `200` | Creates the overview (`201`) or replaces it (`200`). There is no DELETE. |
| PATCH | ADMIN, VERIFIER | `200` | `/status`: review decision, `VERIFIED` or `REJECTED` (see Review). |

PUT body:

```json
{ "version": 1, "overview": "Founded in the Mamluk period ...", "sourceId": 3 }
```

- Omit `version` to create. Once the overview exists, `version` is required and must match (`409` otherwise). Of two simultaneous first PUTs, one gets `201` and the other `409`.
- `overview` is required, trimmed, not blank, and at most 20000 characters. `sourceId` is required and must reference an existing source (`422`).
- Full replacement: the request replaces both `overview` and `sourceId`. Replacing the source is allowed; the previous source remains in the audit log.

### Historical events

`/api/v1/villages/{villageId}/history/events`

| Method | Path | Roles | Success | Description |
|---|---|---|---|---|
| GET | (collection) | ADMIN, EDITOR, VERIFIER, VIEWER | `200` | The village timeline (paginated). |
| GET | `/{id}` | ADMIN, EDITOR, VERIFIER, VIEWER | `200` | One event of this village. |
| POST | (collection) | ADMIN, EDITOR | `201` | Creates an event. |
| PUT | `/{id}` | ADMIN, EDITOR | `200` | Full replacement; `version` required. |
| PATCH | `/{id}/status` | ADMIN, VERIFIER | `200` | Review decision: `VERIFIED` or `REJECTED` (see Review). |
| DELETE | `/{id}?version=n` | ADMIN | `204` | Deletes the event; `version` required. |

POST body:

```json
{ "title": "Battle nearby", "description": null, "yearFrom": 1917, "yearTo": 1918, "sourceId": 3 }
```

PUT body: the same fields without `sourceId`, plus `version`. The source is fixed at creation (decision 18): sending `sourceId` on PUT returns `400`.

| Field | Rules |
|---|---|
| `title` | Required, trimmed, not blank, at most 200 characters |
| `description` | Optional, at most 5000 characters |
| `yearFrom`, `yearTo` | Optional integers within the PostgreSQL `INTEGER` range |
| `sourceId` | Required on POST; the source must exist (`422`). Not accepted on PUT |

### Historical years

- Years are whole years with no month or day. A negative year means BCE, for example `-300`. There is no rule for a year 0.
- An event may have no years (undated) or only one of them.
- `yearTo` must not be earlier than `yearFrom` (`422`; also a database `CHECK`). Neither year may be later than the current year (`422`).

### Timeline

GET collection parameters: `page` (default `1`, minimum `1`) and `size` (default `20`, `1` to `100`). Any other query parameter, including `sort`, returns `400`.

Order, always:

1. `yearFrom` ascending, undated events (`yearFrom` null) last;
2. `yearTo` ascending, null last;
3. `id` ascending as a deterministic tie-breaker, so pages never overlap.

`totalElements` and `totalPages` stay correct for a page past the end, which returns an empty `content`. A village without events returns an empty first page. The query is a single parameterized SQL statement (ADR 004).

### Events, concurrency and status

- PUT replaces every editable field: an omitted optional field becomes `null`.
- PUT and DELETE return `409` when `version` is stale. An event addressed through another village returns `404`.
- New overviews and events are `PENDING`. Changing the content of a `VERIFIED` record resets it to `PENDING` and clears `verifiedBy`/`verifiedAt`. A `REJECTED` overview that is rewritten also goes back to `PENDING` (the rejection stays in the audit log). A `REJECTED` event cannot be edited (`422`); it is deleted and created again. `PENDING` is kept. Sending the stored values changes nothing.
- A content edit sets `updatedBy` to the editor; creation and review decisions do not change it.

### Review

`PATCH /api/v1/villages/{villageId}/history/overview/status` and `PATCH /api/v1/villages/{villageId}/history/events/{id}/status` (ADR 007).

```json
{ "status": "REJECTED", "version": 3, "reason": "Not supported by the cited source" }
```

- `status` is `VERIFIED` or `REJECTED` (`400` otherwise). `version` is required and must match (`409`). `reason` is required for `REJECTED`, optional for `VERIFIED`, never blank, at most 1000 characters (`400`).
- Only `PENDING` (or `DISPUTED`) records can be reviewed; reviewing a `VERIFIED` or `REJECTED` record returns `422`. History never becomes `DISPUTED` automatically.
- The reviewer must differ from `createdBy` and from `updatedBy` (`422`).
- `VERIFIED` sets `verifiedBy`/`verifiedAt`; `REJECTED` leaves them `null`. The version increases by one.
- The decision and its audit row (`VERIFY` or `REJECT`, with `_meta.operation` and `_meta.reason` in `newValue`) are written in one transaction.
- There is no duplicate rule for events: the approved schema and requirements define none.

### Response

Overview: `villageId`, `overview`, `sourceId`, `dataStatus`, `createdBy`, `createdAt`, `updatedAt`, `updatedBy`, `verifiedBy`, `verifiedAt`, `version`.

Event: `id`, `villageId`, `yearFrom`, `yearTo`, `title`, `description`, `sourceId`, `dataStatus`, `createdBy`, `createdAt`, `updatedAt`, `updatedBy`, `verifiedBy`, `verifiedAt`, `version`. IDs are strings.

### Errors

| Status | Code | When |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Invalid body, query or route ID; unknown fields; review without a reason for `REJECTED` |
| `403` | `FORBIDDEN` | Role not allowed (for example EDITOR on a review route) |
| `404` | `RESOURCE_NOT_FOUND` | Missing village, overview or event |
| `409` | `CONFLICT` | Stale or unexpected `version`, concurrent first overview |
| `422` | `BUSINESS_RULE_VIOLATION` | Year rules, missing source, edit of a `REJECTED` event, review of a decided record, self-review |

Every change writes an audit row (`HistoricalOverview` or `HistoricalEvent`, actions `CREATE`, `UPDATE`, `DELETE`, `VERIFY`, `REJECT`) in the same transaction.

## Community facilities

All routes require a JWT bearer token. The collection is `/api/v1/villages/{villageId}/facilities`. A facility belongs to exactly one village. The detail route, PUT and DELETE look up the facility within that village.

| Method | Path relative to the collection | Roles | Success |
|---|---|---|---|
| GET | Collection | ADMIN, EDITOR, VERIFIER, VIEWER | 200, paginated facilities |
| GET | `/{facilityId}` | ADMIN, EDITOR, VERIFIER, VIEWER | 200, facility |
| POST | Collection | ADMIN, EDITOR | 201, created facility |
| PUT | `/{facilityId}` | ADMIN, EDITOR | 200, current facility after replacement |
| DELETE | `/{facilityId}?version=0` | ADMIN | 204, empty body |

### List and detail

`page` starts at 1. `size` defaults to 20 and accepts 1–100. Use `facilityType` for an exact, case-sensitive filter. The supported types are `SCHOOL`, `CLINIC`, `LIBRARY`, `COMMUNITY_CENTER`, `PARK`, `SPORTS` and `OTHER`. Sort by `id`, `name` or `createdAt` followed by `,asc` or `,desc`. The default is `id,asc`. Equal names or timestamps use ascending ID as the tie-breaker.

Example: `GET /api/v1/villages/4/facilities?facilityType=CLINIC&sort=name,asc&page=1&size=10`. An existing village with no matching records returns `{"content":[],"page":1,"size":10,"totalElements":0,"totalPages":0}`. An unknown village returns 404.

### Create, replace and delete

Example POST body: `{"facilityType":"CLINIC","name":"Village clinic","description":"Primary care"}`.

Example response:

```json
{"id":17,"villageId":4,"facilityType":"CLINIC","name":"Village clinic","description":"Primary care","createdBy":8,"createdAt":"2026-01-15T12:00:00.000Z","updatedAt":"2026-01-15T12:00:00.000Z","version":0}
```

Name is trimmed and must contain 1–200 Unicode code points. Names can repeat in one village. Description accepts text or null. Both text fields reject NUL. Unknown and server-managed body fields are rejected. The JWT principal supplies the creator. Responses use safe numeric IDs and versions, ISO timestamps, and a nullable creator for existing records.

PUT requires the full editable representation and the expected numeric version, for example `{"facilityType":"CLINIC","name":"Central clinic","version":0}`. Omitted or null description clears the stored description. A changed PUT increments the version once and preserves the village, ID, creator and creation time. An identical PUT at the current version preserves the update time, version and audit history. DELETE requires the expected version in the query, accepts zero, and permanently deletes the facility. Repeating a successful DELETE returns 404.

Direct Facility mutations write one `Facility` audit row in the same transaction, including actor, facility ID and request ID. CREATE stores null/after, UPDATE stores before/after, and DELETE stores before/null. Audit failure rolls back the mutation. Village cascade deletion falls outside this direct API audit boundary. The server generates a request ID when omitted. On writes a supplied `X-Request-Id` must be nonblank, contain no control characters and fit within 64 characters.

### Errors and verification

| Status | Code | When |
|---|---|---|
| 400 | VALIDATION_ERROR | Invalid ID, body, list query, version or write request ID |
| 401 | UNAUTHORIZED | Missing or invalid bearer token |
| 403 | FORBIDDEN | Authenticated role cannot perform this operation |
| 404 | RESOURCE_NOT_FOUND | Missing village, missing facility or facility in another village |
| 409 | CONFLICT | Stale version, or a changed PUT would exceed the safe integer version range |
| 500 | INTERNAL_SERVER_ERROR | Unexpected persistence or audit failure |

Facility entity and service unit tests passed **54/54**. Facility HTTP E2E with signed JWTs, production guards and mocked persistence passed **162/162**. Separately, the built server passed **52/52** real HTTP/PostgreSQL checks on disposable PostgreSQL 16.16 with all six migrations and four real role logins. Two competing PUTs returned 200 and 409 with one UPDATE audit row. Forced audit errors on POST, PUT and DELETE each returned 500 and preserved the facility and audit tables.

Regressions passed: Geography **244/244** unit and **17/17** PostgreSQL tests, Village **21/21** module unit and **40/40** HTTP/PostgreSQL tests. The Village HTTP fixtures use the login endpoint. The project TypeScript check and Nest production build passed. Machine-readable contract: [Facilities OpenAPI 3.0.3](./facilities.openapi.json).
## 13. Economic Activities

Each activity belongs to one village. Authenticate with `POST /api/v1/auth/login` using email and password, then send `Authorization: Bearer <access_token>`. Path IDs are positive JavaScript-safe integers. The collection path is `/api/v1/villages/{villageId}/economic-activities`. [OpenAPI 3.0.3 contract](./economic-activities.openapi.json)

| Method and path | Roles | Success |
|---|---|---|
| GET collection | ADMIN, EDITOR, VERIFIER, VIEWER | 200, paginated activities in this village |
| GET collection/{activityId} | Same four roles | 200, activity detail |
| POST collection | ADMIN, EDITOR | 201, created activity |
| PUT collection/{activityId} | ADMIN, EDITOR | 200, full replacement or current record on identical input |
| DELETE collection/{activityId}?version=0 | ADMIN | 204, empty body |

**Listing.** `page` starts at 1. `size` defaults to 20 and accepts 1–100. The offset must be a safe integer. Filter by exact `category` and sort by `id`, `name`, or `createdAt` with `asc` or `desc`. The default is `id,asc`. Non-ID sorts use ascending ID to break ties. For example, `GET /api/v1/villages/4/economic-activities?category=CRAFT&sort=name,asc&page=1&size=2` returns `content`, `page`, `size`, `totalElements`, and `totalPages`. An existing village with no matches returns 200 with an empty array and zero totals. A page beyond the last retains the filtered totals.

**Writing.** POST and PUT require `category` (CROP, CRAFT, INDUSTRY, or OTHER) and `name` (1–200 Unicode code points after trimming). Optional `description` accepts text or null. Both text fields reject NUL. Duplicate names are allowed. Unknown and server-managed body fields are rejected. The server derives the creator from the authenticated account.

Example POST body:

```json
{"category":"CROP","name":"Olives","description":"Local olive growing"}
```

Example 201 response:

```json
{"id":17,"villageId":4,"category":"CROP","name":"Olives","description":"Local olive growing","createdBy":2,"createdAt":"2026-11-23T10:00:00.000Z","updatedAt":"2026-11-23T10:00:00.000Z","version":0}
```

**Versioning and audit.** PUT takes the expected version as a JSON integer; DELETE takes it in the query string and accepts no body. Versions are nonnegative safe integers. For example, replacing activity 17 with `{"category":"CROP","name":"Olive growing","version":0}` clears its description and advances its version to 1. The creator and creation timestamp are preserved. An identical replacement still checks the version and preserves the timestamp, version, and audit history. A stale client receives 409 and can fetch the current record before deciding whether to retry. To delete the changed activity, send `DELETE /api/v1/villages/4/economic-activities/17?version=1`.

A successful mutation and its CREATE, UPDATE, or DELETE audit row commit together. Each audit records the actor, entity type and ID, request ID, and complete before/after values. The missing side is null on create or delete. Supply an optional `X-Request-Id` of at most 64 characters on writes; the server generates an ID when omitted.

| HTTP | Code | Cause |
|---|---|---|
| 400 | VALIDATION_ERROR | Invalid ID, query, payload, expected version, or oversized write request ID |
| 401 | UNAUTHORIZED | Missing, invalid, or expired bearer token |
| 403 | FORBIDDEN | Authenticated role lacks write permission |
| 404 | RESOURCE_NOT_FOUND | Missing village, missing activity, or activity belongs to another village |
| 409 | CONFLICT | Stale version, or a changed record cannot increment its version within the safe integer range |
| 500 | INTERNAL_SERVER_ERROR | An unexpected failure, including an unsuccessful audit insertion; the mutation rolls back |

### Verification evidence

| Execution | Passed | Failed |
|---|---:|---:|
| Economic Activities unit tests | 41 | 0 |
| Economic Activities HTTP E2E, real guards and mocked persistence | 159 | 0 |
| Economic Activities live HTTP scenarios, built Nest app and PostgreSQL 16.16 | 46 | 0 |
| Geography unit / PostgreSQL regression tests | 244 / 17 | 0 / 0 |
| Village unit tests | 21 | 0 |
| Village HTTP E2E, disposable PostgreSQL 16.16 | 40 | 0 |

The live runner used six real migrations and four temporary accounts. Its HTTP checks validated response schemas against the OpenAPI document. Two simultaneous PUTs were observed waiting on the same PostgreSQL row before release. One succeeded and advanced version 1 to 2, the other received 409, and only the winner added an audit row. A disposable audit-table constraint forced POST, PUT, and DELETE audit insertions to fail. Each returned 500 and left the complete activity and audit tables unchanged. Successful deletion preserved the village and creator. TypeScript and the Nest build passed.

After the test fixtures switched to bearer tokens obtained through the login endpoint, all three Village HTTP suites passed with the production JWT and role guards active.

To repeat on Windows with PowerShell 7, build the application, then run `pwsh -NoProfile -File test/run-economic-activity-live.ps1 -PgBin <PostgreSQL-bin-directory>`. The runner initializes a fresh local cluster, runs the feature and regression suites in separate test databases, and removes the cluster on completion or test failure. [Live scenarios](../test/economic-activity-live.cjs) · [Cluster and regression runner](../test/run-economic-activity-live.ps1)
