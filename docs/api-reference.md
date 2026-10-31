# Qaryati API Reference — P1

## 1. Overview

This document describes the Village Identity and Administration API implemented by P1.

The endpoints documented here reflect the current controller routes. Authentication and authorization depend on the application's configured guards and role handling.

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
