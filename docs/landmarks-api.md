# Qaryati Landmark API reference

P4 manages Landmarks within a village. The [OpenAPI 3.0.3 specification](landmarks.openapi.json) includes the request and response schemas and synthetic examples for all five operations.

## Authentication and visibility

Log in with email and password at `POST /api/v1/auth/login`. Send the returned `access_token` as `Authorization: Bearer <access_token>` on every Landmark request. The guards check the JWT and the enabled account's current role. See the [authentication reference](authentication-users-verification-api.md).

All paths below use the collection URL `/api/v1/villages/{villageId}/landmarks`. Both path IDs must contain decimal digits and represent positive safe integers (maximum 9007199254740991).

| Method | Resource | Roles | Success |
|---|---|---|---|
| GET | Collection | ADMIN, EDITOR, VERIFIER, VIEWER | 200 paginated results |
| GET | `/{landmarkId}` under the collection | ADMIN, EDITOR, VERIFIER, VIEWER | 200 Landmark |
| POST | Collection | ADMIN, EDITOR | 201 Landmark and relative `Location` header |
| PUT | `/{landmarkId}` under the collection | ADMIN, EDITOR | 200 replaced Landmark |
| DELETE | `/{landmarkId}?version={expectedVersion}` under the collection | ADMIN | 204 with an empty body |

ADMIN, EDITOR, and VERIFIER can read every status. VIEWER sees only VERIFIED records. A hidden detail returns 404, and a hidden record contributes neither content nor counts to a VIEWER list. New records start PENDING. **A Landmark verification/review endpoint is not currently implemented. Adding one requires a P2–P4 integration decision.**

## List and detail

Example: `GET /api/v1/villages/7/landmarks?page=1&size=20&landmarkType=SPRING&dataStatus=VERIFIED&sort=name,asc`.

| Query field | Behavior |
|---|---|
| `page` | One-based, default 1. The page and computed offset must be safe integers. |
| `size` | Integer from 1 through 100, default 20. |
| `landmarkType` | Optional exact type from the write schema below. |
| `dataStatus` | Optional PENDING, VERIFIED, DISPUTED, or REJECTED. A VIEWER requesting a status other than VERIFIED receives an empty page. |
| `sort` | One of `id`, `name`, or `createdAt`, optionally followed by a comma and `asc` or `desc`. Direction is case-insensitive and defaults to ascending. Default sort is `id,asc`. Sorting by name or creation time breaks ties by ascending ID. |

An unknown village returns 404. An existing village with no visible matches returns 200, for example:

```json
{"content":[],"page":1,"size":20,"totalElements":0,"totalPages":0}
```

A populated `content` array contains the same objects as detail GET. Looking up an ID under the wrong village returns 404.

## Create and replace

Send `Content-Type: application/json`. POST and PUT accept the same editable fields. PUT also requires `version` in the JSON body. Unknown properties, including client-supplied status, reviewer, creator, IDs of the Landmark or village, and timestamps, are rejected.

| Field | Rule |
|---|---|
| `name` | Required string, trimmed, nonempty, maximum 200 characters, no NUL. |
| `landmarkType` | Required. HERITAGE, ARCHAEOLOGICAL, SPRING, RELIGIOUS, VIEWPOINT, TRADITIONAL_BUILDING, or OTHER. |
| `sourceId` | Required positive safe JSON integer referencing an existing Source. |
| `description` | Optional string or null. No NUL. |
| `latitude`, `longitude` | Both numeric or both absent/null. Latitude ranges from −90 to 90 and longitude from −180 to 180, inclusive. At most six decimal places. Responses use JSON numbers or null. |
| `version` | PUT only. Required nonnegative safe JSON integer equal to the current version. Read the version from the response. |

Example POST to `/api/v1/villages/7/landmarks`:

```json
{"name":"Village spring","landmarkType":"SPRING","sourceId":4,"latitude":31.8,"longitude":35.2}
```

Example 201 response, also illustrating the detail GET shape. The response carries `Location: /api/v1/villages/7/landmarks/12`. IDs and versions here are illustrative.

```json
{
  "id": 12, "villageId": 7, "name": "Village spring", "landmarkType": "SPRING",
  "sourceId": 4, "description": null, "latitude": 31.8, "longitude": 35.2,
  "dataStatus": "PENDING", "createdBy": 3, "createdAt": "2026-11-01T08:00:00Z",
  "updatedAt": "2026-11-01T08:00:00Z", "verifiedBy": null, "verifiedAt": null, "version": 1
}
```

Example PUT to `/api/v1/villages/7/landmarks/12`:

```json
{"name":"East spring","landmarkType":"SPRING","sourceId":4,"version":1}
```

PUT fully replaces the editable metadata. This example clears the coordinates and description and returns the full Landmark with version 2. Even an identical replacement increments the version once. The creator, creation time, and village are preserved. Updating a VERIFIED Landmark resets it to PENDING and clears `verifiedBy` and `verifiedAt`. PENDING, DISPUTED, and REJECTED retain their status.

## Delete, concurrency and audit

For the example above, send `DELETE /api/v1/villages/7/landmarks/12?version=2` with no body. The required query value is a nonnegative safe integer written in decimal digits, including zero. Success permanently removes the row and returns 204 with an empty body. Subsequent detail GET and DELETE return 404.

PUT and DELETE match the village, Landmark ID, and expected version in the database write. A stale version on an existing record returns 409. Fetch the latest detail before deciding whether to retry. CREATE, UPDATE, and DELETE audit entries use the same transaction as the write. Audit failure rolls the write back. An optional `X-Request-Id` identifies the request in its response and audit entry. Writes accept at most 64 characters; the server generates an ID when omitted.

## Errors

| Status | Error code | Typical cause |
|---|---|---|
| 400 | VALIDATION_ERROR | Invalid ID, version, sort, request body, coordinate pair, or oversized write request ID. |
| 401 | UNAUTHORIZED | Missing, expired, or invalid token, or disabled account. |
| 403 | FORBIDDEN | Authenticated role lacks write permission. |
| 404 | RESOURCE_NOT_FOUND | Missing village, missing or wrong-village Landmark, or detail hidden from VIEWER. |
| 409 | CONFLICT | Stale version, PUT version that cannot safely increment, or a database integrity conflict. |
| 422 | BUSINESS_RULE_VIOLATION | The Source referenced by POST or PUT does not exist. |
| 500 | INTERNAL_SERVER_ERROR | Unexpected server or audit-write failure. |

A DTO validation error may also include `fieldErrors`. Example stale PUT response:

```json
{"statusCode":409,"code":"CONFLICT","message":"Landmark was modified; reload and retry","requestId":"sample-update","timestamp":"2026-11-02T08:00:01Z","path":"/api/v1/villages/7/landmarks/12"}
```

## Completed test evidence

Results below are from the completed Landmark testing phases through `c8abd02`.

| Suite | Recorded result and scope |
|---|---|
| [Landmark service unit tests](../src/landmark/services/landmark.service.spec.ts) | 27/27 passed. Covers scoping, visibility, version checks, and transactional audit behavior. |
| [HTTP E2E tests](../test/landmark.e2e-spec.ts) | 113/113 passed. Covers the five routes through HTTP with mocked persistence, including role restrictions, validation, missing records, stale writes, and empty 204 responses. |
| [Live PUT](../test/live/landmark-put.cjs) and [live DELETE](../test/live/landmark-delete.cjs) | 7/7 runner-reported tests passed, counting the DELETE parent and its five cases plus the PUT suite. Real HTTP and isolated PostgreSQL verified competing writes, audit snapshots, rollback after forced audit failure, and preservation of referenced rows on delete. |
| [Newman runner](../test/live/landmark-postman.cjs) | Complete collection on isolated PostgreSQL: **50 requests, 100 assertions, 0 failures**. Audit checks passed and the disposable database was removed. The safety probe sent zero requests. |
| [Postman collection](../postman/Qaryati_Landmarks.postman_collection.json) | Validated against the official Postman Collection v2.1 schema. The [example environment](../postman/Qaryati_Landmarks_Local.postman_environment.json) disables writes by default. |
