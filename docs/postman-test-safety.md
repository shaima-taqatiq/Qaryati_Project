# Postman test safety and verification ID validation

This update adds isolated-environment safeguards and PostgreSQL BIGINT boundary checks. It does not change the shared database schema, the global PostgreSQL type parser, or other feature modules.

## Configure an isolated backend before enabling writes

Provision an independent disposable PostgreSQL database or container and a backend connected exclusively to it. Do not point this collection at the shared team database. No new schema inside the shared database is required or approved by this procedure.

Import the collection and its blank environment. Configure these local environment values:

| Variable                                       | Required local value                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| `base_url`                                     | The isolated backend URL, including `/api/v1`, with no trailing slash |
| `isolated_test_base_url`                       | Exactly the same isolated backend URL                                 |
| `test_environment`                             | `isolated-disposable`                                                 |
| `allow_test_writes`                            | `true`                                                                |
| `admin_email`, `admin_password`                | A bootstrap administrator in that isolated database                   |
| `fixture_village_id`, `fixture_source_id`      | Existing prerequisites in the isolated database                       |
| `nonexistent_record_id`, `nonexistent_user_id` | Valid positive IDs confirmed absent there                             |

The environment export leaves both isolation fields blank and write opt-in disabled. Potentially writing requests, including negative tests, are blocked before sending unless all safety settings match. Login, normal GET, HEAD, and OPTIONS requests do not receive this write gate. The disposable-account login and its final GET check also require the isolation settings.

The isolation settings are an explicit operator declaration. A client cannot prove which database a server uses merely from its URL. Verify the backend database configuration before setting the flag. A different port alone does not establish database isolation. Avoid competing global, data-file, or local variables with the same names; shadowed safety settings and disposable identity values are rejected.

## Disposable administrator lifecycle

Run one collection iteration in the supplied order:

1. The normal ADMIN login captures the bootstrap identity and creates a new run tag. It clears previous self-management fixture identities and credentials.
2. `Setup: create disposable self-management ADMIN` creates a fresh ADMIN with a run-specific username, an `example.test` email, and a runtime-generated password. Only an expected 201 response for a distinct, active ADMIN registers the fixture.
3. `Setup: login disposable self-management ADMIN` captures only the new account's token.
4. All four self-management requests use this disposable token and target this disposable ID. The leading-zero tests prefix that ID with zero. Preconditions reject the bootstrap ID, stale fixture markers, mismatched token subjects, expired tokens, changed URLs, or substituted bearer authentication.
5. Responses must be 403 with the specific self-management error, rather than merely any permission error. An unexpected result clears the fixture token and authentication marker, blocking later self-management writes.
6. `Verify disposable self-management ADMIN remains unchanged` uses the bootstrap account for a read-only check that the fixture identity, ADMIN role, and enabled status remain unchanged.

Enable Runner's stop-on-error setting. Do not rerun the first ADMIN login in the middle of an iteration because it resets the run's fixture variables. Each complete run creates six test users and six review records, plus audit entries.

## Cleanup

The existing user controller does not expose a user-deletion endpoint. This update adds no deletion endpoint or automatic SQL cleanup. User IDs can be referenced by audit and review records, so deleting individual users is not a safe general cleanup strategy.

After inspecting the results:

1. Preserve only sanitized execution evidence without credentials, tokens, request bodies, or authentication headers.
2. Confirm the exact database/container is the independently provisioned disposable test environment. Then discard it using the owner's approved provisioning/teardown procedure. Never perform that operation on the shared project database or its schema.
3. Clear locally generated passwords/tokens and the `self_test_admin_*` variables in Postman, or switch back to a freshly imported blank environment.

Do not export the populated runtime environment. The collection and checked-in environment contain no runtime passwords or signed JWTs.

## Verification record IDs

Both verification service methods accept canonical positive decimal IDs from `1` to `9223372036854775807`. The validator checks the decimal form and maximum length before `BigInt` comparison. It never converts record IDs to JavaScript Number. Invalid or overflowing values produce HTTP 400 before a transaction; valid absent IDs retain the existing 404 behavior.

Jest regression cases cover both methods with invalid syntax, leading zeros, out-of-range numbers, the exact BIGINT maximum, and a valid integer above JavaScript's safe-number limit. Two Postman requests additionally cover maximum-plus-one errors for the two HTTP routes.

The global BIGINT-to-Number parser remains unchanged. These tests verify exact input validation and query parameters; they do not claim to fix database-read precision across the application.

## Validation scope

Run locally:

```powershell
npm.cmd run build
npm.cmd test -- --runInBand
```

`postman/collection-safety.spec.ts` executes the actual exported scripts offline using a mocked Postman API. It verifies fail-closed write gates, isolation declarations, primary-account protection, stale fixtures, changed URLs/authentication, unsafe response handling, final active-role checks, and empty exported secrets. It makes no HTTP or PostgreSQL connections.

Historical Postman evidence in `docs/postman-execution-results.json` predates this remediation. Do not present those historical runs as execution evidence for the new requests. Until an independent isolated backend is configured and the updated collection is run there, the new database-writing API scenarios are **NOT EXECUTED**. An offline safety test is not an API integration test.

## Local validation on 2026-11-12

- Build: passed (`npm.cmd run build`).
- Full Jest suite: 18 suites, 154 tests passed, zero failures. This includes 24 new verification ID boundary cases and 45 offline Postman safety cases.
- Postman JSON syntax/security: passed. The collection contains 76 requests, 248 response-test definitions, and 153 compiled script blocks including its collection-level pre-request gate.
- Database-writing API execution on 2026-11-12: **PASSED**, 76 requests and 248 assertions, zero failures, using a separate temporary PostgreSQL process and database with generated credentials. No connection to the shared qaryati database was used for this execution.
- No global BIGINT parser, database schema, optional Guards/rollback tests, or other feature modules were changed.
- No source changes were staged, committed, pushed, or submitted as a pull request.

## Independent API execution evidence

The updated collection was executed successfully on 2026-11-12 using Newman 6.2.3 and an independently initialized, loopback-only PostgreSQL cluster. The isolated bootstrap ADMIN retained its role, enabled state and password hash. The disposable self-management ADMIN was distinct and remained active with ADMIN role. No self-management updates were recorded; ten expected audit entries were checked for user updates and review decisions. Both out-of-range verification requests returned the expected validation error.

The temporary PostgreSQL process and backend were stopped, and only their verified temporary data directory was removed. The project .env and original untracked docs/Pull Reques fingerprints were unchanged. Credentials and runtime tokens were kept out of the exported collection, environment and evidence. Sanitized results are saved locally in docs/postman-isolated-remediation-results.json; nothing was committed or pushed.
