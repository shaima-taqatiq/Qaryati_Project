# Secure Audit Log Viewer

`GET /api/v1/audit-logs` is a read-only ADMIN endpoint. It uses the existing JWT guard, which reloads the account from PostgreSQL on every protected request. An old ADMIN JWT cannot retain access after demotion or disabling. No new login mechanism or audit writer was introduced.

## Query contract

All parameters are optional; unknown parameters return 400. Filters combine with AND and use bound SQL parameters.

| Parameter | Validation / default |
| --- | --- |
| page | Integer 1..2147483647, default 1 |
| size | Integer 1..100, default 20 |
| actorUserId | Canonical positive decimal BIGINT string, maximum 9223372036854775807 |
| entityId | Same exact BIGINT validation |
| entityType | 1..60 ASCII letters/digits/underscore/hyphen, starting with a letter; exact case-sensitive match |
| action | CREATE, UPDATE, VERIFY, REJECT, DELETE or LOGIN_FAILED |
| requestId | 1..64 ASCII letters/digits/underscore/hyphen, starting with a letter/digit |
| from / to | Supported ISO 8601 calendar timestamp with explicit timezone; inclusive bounds; from must not exceed to as an instant |

Date filters use Gregorian calendar years 0001..9999 and an uppercase `T`/`Z`, or a numeric offset from `-15:59` through `+15:59` (offset minutes 00..59). Prefer `YYYY-MM-DDTHH:mm:ss[.ffffff]Z` or the same form with `+HH:mm`/`-HH:mm`. At most six fractional digits are supported, matching PostgreSQL microsecond precision; extra digits return 400 rather than being silently rounded. Leap seconds, 24:00, date-only values, missing timezones, named timezones, week/ordinal dates and mixed time separators are unsupported.

Previously accepted ISO basic/reduced time forms remain supported: `T123045Z`, `T12:30Z`, `T12Z`, and a decimal comma instead of a decimal point. A fraction applies to the last supplied time unit (`T12.5Z` means 12:30). These forms are normalized to extended time with six fractional second digits before binding SQL parameters. Invalid calendar dates/offsets are rejected both at HTTP validation and at the service boundary, before constructing an audit query. URL-encode a positive offset's `+` as `%2B`, or let your HTTP client's query encoder do so.

Range comparisons use exact microseconds after applying the UTC offset, not lexicographic order or millisecond-only `Date.parse`. Equal instants expressed with different offsets are allowed, including across day/year/leap-day boundaries. Filtering remains `created_at >= from AND created_at <= to`; response timestamps retain the existing JavaScript Date/JSON representation and may display milliseconds even though filtering preserves microseconds.

Example (placeholder IDs, not actual database fixtures):

```http
GET /api/v1/audit-logs?entityType=AppUser&entityId=42&action=CREATE&page=1&size=20
Authorization: Bearer <local-runtime-token>
```

```json
{
  "content": [{
    "id": "9007199254740993",
    "userId": "2",
    "entityType": "AppUser",
    "entityId": "42",
    "action": "CREATE",
    "requestId": "example-request-id",
    "createdAt": "2026-11-19T12:00:00.000Z",
    "oldValue": null,
    "newValue": { "role": "VIEWER", "enabled": true }
  }],
  "page": 1,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

Ordering is createdAt descending, then numeric ID descending. Unknown-but-valid IDs/filters return 200 with content=[], totalElements=0 and totalPages=0; they do not return 404. Invalid input returns the standard 400 VALIDATION_ERROR envelope, missing/invalid/disabled authentication returns 401, and current non-ADMIN roles return 403. Database failures use the existing sanitized 500 envelope.

## Privacy and precision

The API never returns raw old_value/new_value JSON. A separate pure mapper allows only typed, known values:

- AppUser CREATE/UPDATE: valid role and boolean enabled.
- VillageName/NameOrigin VERIFY/REJECT: valid dataStatus, canonical string verifiedBy and timestamp verifiedAt.
- Unknown entity/action combinations: oldValue/newValue null. Invalid values and additional keys are omitted; an empty safe object becomes null.

Usernames, emails, passwords, hashes, tokens and nested objects are not allowlisted. The actor is represented by ID, without joining the user account. Historical malformed numeric verifiedBy metadata is omitted rather than converted to a potentially rounded ID. Audit metadata remains unchanged in storage.

The reader explicitly selects id, user_id and entity_id cast to PostgreSQL text **before** the global BIGINT parser can convert them to Number. Sorting and filtering still operate on the original numeric database columns. The shared parser, entity schema, indexes, write service and transaction paths are unchanged.

## Operational limits and verification

Existing primary-key, entity/entity-ID and createdAt indexes are reused; no migration was added. Arbitrary combinations of actor/action/request-ID filters may require scans. Count and page selection are separate queries, so concurrent inserts may change totals between them. Offset pagination does not provide a stable snapshot across requests. There is no audit edit/delete/export endpoint, frontend dashboard, new retention policy or production scale certification.

The reader is application-level read-only; it does not introduce a dedicated database read-only role. An isolated PostgreSQL test also executes it successfully inside a READ ONLY transaction. Integration tests compare stored rows before and after reads, prove numeric tie ordering and BIGINT precision while the production Number parser is active, and exercise production JWT/RBAC guards against current database roles.

Run `npm.cmd test -- --runInBand`, `npm.cmd run test:rollback`, and `npm.cmd run test:postman -- --allow-test-writes`. Both live runners provision and verify their own disposable PostgreSQL process/database and clean it up; never point the write-enabled collection at the shared database. The existing Postman workflow is preserved and now includes the Audit Log Viewer folder. Swagger loads the same updated OpenAPI contract at /api/docs/openapi.json; use /api/docs and Authorize with a locally obtained disposable JWT.

Current execution counts and verified file hashes are recorded separately in audit-viewer-validation-results.json. Older security/performance reports are historical evidence and are not implicitly rerun by this feature.
