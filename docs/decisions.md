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

The current implementation uses global JwtAuthGuard and RolesGuard providers. Protected requests require a signed, unexpired Bearer JWT and an enabled database account. Role checks use the current database role. The login route is explicitly public. There is no header-based authentication bypass; the former unused TEMP_AUTH_ENABLED flag was removed on 2026-11-28.

**Why:** Centralized authorization keeps access-control rules consistent, and reloading current account state makes role changes and deactivation effective on subsequent protected requests.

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

## 14. Authentication, Users and Verification password, token and transaction decisions

- Passwords are hashed with Argon2id and excluded from normal entity selections; API responses omit hashes. This provides one-way password verification without storing plaintext credentials. The older internal traceability workbook says BCrypt, but the official requirements (page 4) require a justified password-handling policy rather than a particular algorithm. Argon2id is the implemented memory-cost password-hashing policy; both login transports use the same verifier and the missing-account dummy hash is checked against that policy by regression tests. BCrypt is a realistic alternative, not a feature that must be added alongside Argon2id. Changing the algorithm merely to match old planning wording would require a separate compatibility/migration decision; this documentation changes neither hashes nor behavior and does not claim team approval of a workbook update. See [credential-work policy and trade-offs](login-timing-mitigation.md).
- JWT signing/verification is restricted to HS256. JWT_SECRET is private environment configuration of at least 32 characters; access-token lifetime is fixed at 900 seconds. The current module does not read JWT_EXPIRES_IN. A short token lifetime limits credential exposure, while database account checks make deactivation/role changes effective before expiration.
- Five implemented mutation paths share their business transaction with Audit: user creation, role change, account-status change, VillageName review and NameOrigin review. Role/status changes and reviews lock their target rows; creation inserts the user and its CREATE audit atomically. An audit error propagates rather than silently accepting an unaudited mutation. The isolated PostgreSQL suite checks successful commits and rollback failures; creating a user is no longer omitted from this description. Role/status changes additionally use the documented transaction advisory lock under READ COMMITTED for the local last-enabled-ADMIN policy, which remains pending team integration approval. See the [locking boundary](authentication-architecture.md#last-enabled-admin-protection-local-implementation) and [dated validation index](backend-validation-index.md).
- User IDs are canonicalized before self-identity comparison; verification IDs are validated against PostgreSQL BIGINT without Number conversion. The global database parser's precision limitation is a separate shared decision and is unchanged.
- Write-enabled API tests require an explicitly declared isolated disposable backend and use a fresh disposable ADMIN for self-management tests. The operator must verify the real database configuration; a different URL or port alone is not proof of isolation.
- Login alone uses @nestjs/throttler with default budgets of five requests per minute per client IP and normalized email plus twenty per client IP across all emails, in each process, returning 429 and Retry-After (per-account keying added on 2026-11-28 so one locked account no longer blocks others on the same machine). CORS, trusted proxy addresses and shared limiter storage for multiple instances remain team deployment decisions.

See [the Authentication, Users and Verification API contract](authentication-users-verification-api.md), [OpenAPI specification](authentication-users-verification.openapi.json), and [isolated test safety guide](postman-test-safety.md).
