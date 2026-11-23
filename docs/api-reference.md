# Qaryati API Reference — P1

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

Supports `page`, `size`, `sort`, `nameType`, and `dataStatus`.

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

Supports `page`, `size`, `sort`, and `dataStatus`.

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
