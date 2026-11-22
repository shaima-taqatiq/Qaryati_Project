# Paginated User Management

`GET /api/v1/users/paginated` is an ADMIN-only, read-only extension. The legacy `GET /api/v1/users` still returns its complete plain Array in createdAt-descending order. No existing response is silently truncated or changed.

## Query contract

| Parameter | Rule |
| --- | --- |
| page | Default 1; canonical positive safe integer |
| size | Default 20; integer 1..100 |
| role | ADMIN, EDITOR, VERIFIER or VIEWER |
| enabled | Exact query strings `true` or `false` |
| q | Trimmed 1..150 characters; literal case-insensitive substring across username OR email |
| sort | One of createdAt/username/email/id followed by comma and asc/desc; default createdAt,desc |

Unknown parameters, arrays, duplicate values, blanks, unsafe integers, unsupported sort expressions and offsets above **1,000,000** return the standard HTTP 400 VALIDATION_ERROR. Offset is `(page-1)*size`; no unsafe multiplication is used to validate this bound. For example page=50001,size=20 is allowed, while page=50002,size=20 is rejected.

The new route also checks raw parameter names before calling the service. This rejects `constructor`, `__proto__` and `toString`, which transformation libraries can otherwise silently discard before DTO validation. The check is local to this endpoint; shared validation infrastructure is unchanged.

```http
GET /api/v1/users/paginated?page=1&size=20&role=VIEWER&enabled=false&q=sample&sort=id,asc
Authorization: Bearer <local-runtime-token>
```

```json
{"content":[],"page":1,"size":20,"totalElements":0,"totalPages":0}
```

Each item contains only id, username, email, role, enabled and createdAt. IDs are exact decimal strings, including BIGINT values above JavaScript's safe integer range. SQL still sorts the original numeric ID column. An ID tie-breaker in the same direction makes other sort fields deterministic. No filter match, or a valid page beyond the last page, returns HTTP 200 with empty content and accurate matching totals.

Filters combine with AND. Search groups username OR email and binds an escaped value: `%`, `_` and backslash are literal characters, not wildcard instructions. Sort columns come from a fixed server-side map. Query values never become executable SQL.

## Security and architecture

The existing JWT guard reloads current role and enabled status; non-ADMIN roles receive 403 and disabled/missing authentication receives 401, even with an old ADMIN JWT. Existing Bearer and enabled browser Cookie transports work unchanged. GET does not require a CSRF token. Cache-Control: no-store and Pragma: no-cache apply to success and error responses. A list request does not create an audit event.

The controller binds a dedicated DTO; UsersService applies validated query conditions and reuses its exact-ID query builder. The existing PageResponse interface and escapeLike helper are reused. The new response uses an explicit field allowlist in addition to the entity's select:false password-hash setting. No parser, schema, migration, index, dependency, authentication logic or teammate module was changed.

## Pagination limits

Offset pagination is intentionally simple. Count and content are separate statements, so concurrent inserts/updates can shift pages or change totals. Deterministic tie ordering is not a consistent snapshot. Large permitted offsets can still be expensive; the cap bounds work but is not a performance certification. Existing ID/username/email indexes remain; case-insensitive substring searches can scan. New indexes/cursor pagination require separate measurement and approval.

The legacy endpoint remains unbounded for backward compatibility; clients should deliberately adopt the new endpoint. No automatic deprecation or legacy safety cap was introduced.

## Validation

Run `npm.cmd test -- --runInBand`, `npm.cmd run build`, `npm.cmd run test:rollback`, then `node scripts/run-postman-regression.cjs --allow-test-writes --pagination-evidence`. Database runners own identity-verified disposable PostgreSQL instances and never fall back to the team database. The final flag saves Newman results to `docs/evidence/users-pagination/newman-results.json` instead of overwriting previous evidence. Runtime credentials are not exported.

The existing collection retains all prior requests and adds a read-only pagination folder. New results and file hashes are saved separately under `docs/evidence/users-pagination/`; final-security-validation and Phase D/E reports remain historical. Exact results are recorded after execution, not assumed from earlier runs.

### Executed results (2026-11-20)

| Check | Final result |
| --- | --- |
| Production build | PASS |
| Complete Jest suite | 653 passed, 36 suites, 0 failed/skipped |
| Isolated PostgreSQL integration | 101 passed, 0 failed/skipped |
| Full Newman collection | 124 requests, 812 passed assertions, 0 failed/skipped |
| Added pagination folder | 15 requests, 110 passed assertions |
| Existing audit SQL checks / verification read-backs | 117 checks / 6 persisted records |
| OpenAPI | 13 operations match controllers/roles/statuses; 274 references, 137 schema/example checks, 81 response cache policies |

See the [validation summary and hashes](evidence/users-pagination/validation-summary.json), [Jest results](evidence/users-pagination/jest-results.json), [PostgreSQL results](evidence/users-pagination/postgres-results.json), [Newman request results](evidence/users-pagination/newman-results.json) and [OpenAPI validation](evidence/users-pagination/openapi-results.json).

Initial checks exposed two obsolete Swagger operation-count assertions and the discarded-unknown-key edge case. Both were addressed before the final full Jest, isolated PostgreSQL and Newman runs. All disposable database/backend processes were stopped and temporary directories removed. The unchanged production login limit remained five attempts per minute; intentional collection waits were not bypassed. No shared database, schema, dependency or Git changes occurred.

Real Chrome/HTTPS checks were not rerun for this extension. Cookie compatibility and current-role enforcement were exercised through production-guard HTTP tests and real isolated PostgreSQL. Earlier browser evidence is historical, not relabeled as a new run. No performance benchmark was performed.
