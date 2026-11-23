# Automated Postman regression and test safety

This update adds isolated-environment safeguards and PostgreSQL BIGINT boundary checks. It does not change the shared database schema, the global PostgreSQL type parser, or other feature modules.

## Current one-command workflow

Install the locked development dependencies using the project's normal setup. Newman 6.2.3 is pinned as a development-only tool. Existing PostgreSQL command-line tools must be available (default on this Windows setup: `C:/Program Files/PostgreSQL/17/bin`; override only the tool directory with `QARYATI_TEST_PG_BIN`).

```powershell
npm.cmd run test:postman -- --allow-test-writes
```

This command builds the application, creates a new loopback-only PostgreSQL process on a free port, verifies its exact data directory and database identity before writes, starts the actual built backend with an explicit environment allowlist, seeds disposable prerequisites, and runs every collection folder in order. It does not read the project `.env`, accept an external database/URL, or fall back to shared services. The `--allow-test-writes` flag is mandatory; the runner refuses to provision anything without it. Each invocation owns fresh random database/account identities, so prior data cannot cause duplicate fixtures.

The current collection contains **93 planned requests**, evolved from the existing suite. Task 4.1 adds a permission-discriminating before-state request and splits the old duplicate-user case into independent username/email cases. It covers Authentication/JWT, RBAC, User Management, Verification, Request ID / Audit Correlation, and Login Rate Limiting / Runtime Cleanup. CLI execution supplies a genuinely signed expired token generated with the disposable backend key; no live token or password is saved to disk. Generated fixture usernames/emails use a new run GUID. Captured JWTs, IDs, request IDs and generated passwords use `pm.variables` run-local scope. Bootstrap credential inputs are moved from the selected local environment into run-local scope and removed from the environment before the first request. The last request clears runtime secrets; on abort, Runner-local variables are discarded. Keep Runner's **Keep variable values** option off and never export request/response history containing login credentials or JWTs.

The default login limit remains **5 requests per 60000 ms per IP**. Ordinary logins are limited to groups of at most five. Before another group, the script waits until at least 61000 ms after the preceding login; it also waits for a clean window before the final rate-limit burst. The final rate-limit folder waits for a clean window, then sends five invalid logins expecting 401 and a sixth expecting 429 with integer Retry-After seconds. There is no relaxed-limit profile, clock manipulation or guard override. Allow roughly 2-3 minutes and a script timeout of at least 75000 ms. Do not select individual folders, run parallel iterations, send manual login requests, or run another client against the same disposable backend during the suite.

On success, the CLI prints and writes `docs/postman-automated-regression-results.json`: executed/planned/skipped requests, passed/failed/skipped assertions, sanitized request/test names, independent audit checks, effective login policy, artifact hashes and verified cleanup. Failures produce a nonzero exit code. A skipped optional fixture or aborted request is not reported as a pass. No populated environment, tokens, passwords, database credentials, request bodies or response bodies are exported. A new run replaces this sanitized result file.

## One-click Postman Collection Runner after isolated setup

To prepare a disposable backend for the desktop/web Postman Runner without writing credentials to a file:

```powershell
npm.cmd run test:postman -- --allow-test-writes --serve
```

1. In that interactive terminal, choose a **new disposable** administrator password at the hidden prompt. Do not reuse any project/shared account password. The runner displays only the verified isolated URL, fixture IDs, temporary bootstrap email and nonsecret safety values. Leave this terminal running.
2. Import the existing collection and `Qaryati_Local.postman_environment.json`. Select **Qaryati Isolated Regression (blank secrets)**. Enter the displayed values locally and enter the password you chose. The exported template has a blank base URL, empty credentials and writes disabled.
3. Open the collection's **Run collection** action. Select all folders, one iteration, sequential execution; disable **Keep variable values**, enable stop on errors, and set script timeout to at least 75000 ms. For Postman Web, select Desktop Agent for localhost access.
4. Click **Run** once. The collection performs setup, logins, token reuse, permission checks, writes, verification decisions, request-ID checks and the final 429 check automatically. The expired-token case is explicitly **SKIPPED / NOT EXECUTED** in UI mode unless a genuinely expired token from this disposable backend is supplied; it is automatically covered in CLI mode.
5. Inspect Runner results. Direct SQL audit assertions are **CLI-only**. The Audit Log Viewer folder additionally checks actual records through the ADMIN-only API. Use the normal CLI command for the complete independent database check. To repeat UI execution, prepare a fresh `--serve` session and re-enter its disposable inputs; each CLI run is independent. Do not reuse old sessions after rate-limit probes.
6. Press Ctrl+C in the provisioning terminal. It stops its owned backend/PostgreSQL, checks the temporary directory identity, removes only that directory and verifies `.env` and `docs/Pull Reques` are unchanged. UI sessions also expire after 15 minutes. UI mode does not claim a CLI test pass or overwrite the automated evidence file.

The database listens only on loopback and all test HTTP calls target loopback. The production Nest bootstrap's listener policy is unchanged; use a trusted development machine and do not expose this temporary backend through a tunnel or public proxy. The configuration declaration in Postman alone cannot prove database ownership; the provisioning harness performs that independent verification.

## Task 4.1: stronger evidence, not a target assertion count

The disposable managed account is now created as ADMIN and authenticated once. `managed_original_token` retains that exact JWT, whose subject must match the newly created account and whose role claim must remain ADMIN. It is distinct from the bootstrap administrator. `Original ADMIN JWT before role change` uses that token for GET /api/v1/users and requires 200. The bootstrap ADMIN then demotes only that disposable account to EDITOR. `Original ADMIN JWT after demotion` reuses the byte-identical token and same GET endpoint and requires 403 FORBIDDEN. A successful before-state marker from the same run is required before the after-state request. No second login replaces the original token. The isolated SQL harness independently verifies token equality and signature/claims, request order, distinct identity, 200-to-403 transition and the final stored EDITOR/enabled state. The existing deactivation/reactivation checks continue using the original token.

`Duplicate username with unique email` preserves the managed username but generates a fresh GUID email. `Duplicate email with unique username` preserves the managed email but generates a fresh username within the 50-character limit. Both require 409 CONFLICT. The isolated harness verifies the independent input differences and confirms no account with either supposedly unique counterpart was inserted.

One shared recursive response check rejects password, passwordHash, password_hash and normalized credential key variants throughout nested objects and arrays. It also rejects known runtime password/token values copied into innocently named fields. The only token exception is the documented root access_token on a successful POST /auth/login response; nested login user objects remain protected. Password-validation metadata such as fieldErrors[].field='password' is not mistaken for a credential field. Redundant `No issued token` cases were removed because the stronger shared check already enforces that rule. The JSON/header/status checks remain for protocol-contract coverage; their count is not presented as a count of independent business/security scenarios.

The six verification assertions formerly named `Review persisted` are now `Review response matches the decision`: a PATCH response alone does not prove storage. For all six successful decisions, the existing isolated harness performs a SELECT from the actual village_name or name_origin table after collection execution, comparing stored status to the requested decision and response, reviewer to the verified JWT actor, verification time and exact version. These six read-back checks are reported separately from Postman assertions and audit checks. That test-quality phase introduced no Audit Viewer or production API change; the later Audit Log Viewer extension below now supplies authorized audit inspection. In desktop/web Runner mode, SQL read-back remains NOT EXECUTED; run the CLI for that evidence.

The exported collection's name is now `Qaryati — Diala | Automated API Regression`, matching the UI name. Re-import the updated local collection to replace the earlier 91-request snapshot in Postman. No environment changes are required. The Runner and CLI commands above are unchanged. The additional `postman/collection-quality.spec.ts` exercises counterexamples offline: a backend accepting the original ADMIN JWT after demotion must fail the after-state expectation; missing before-state evidence or a replaced token must block the probe; nested credential leaks must fail the shared response check. It also checks independent duplicate inputs. These are script regressions, not substitutes for the isolated live run.

## Audit verification boundaries

Only the isolated harness reads `audit_log`. It matches each successful user CREATE, role/status UPDATE and verification decision to exactly one row using the returned X-Request-Id; validates the signed actor identity, affected entity, action, timestamp, safe old/new payload keys and resulting values; rejects extra/missing rows; and verifies that the disposable bootstrap and self-management ADMIN remain active and unchanged. CREATE events are now expected in addition to updates/reviews. Failed or forbidden operations must not create audit rows. These checks use the harness-owned database connection; no new backend API, schema, migration or teammate module is needed.

The full Jest suite includes offline execution of the actual exported safety scripts. Those tests do not replace Newman HTTP/database execution. Historical counts below describe earlier snapshots and are not the current suite result; use the dated automated result JSON for current numbers.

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

The environment export leaves both isolation fields blank and write opt-in disabled. Potentially writing requests, including negative tests, are blocked before sending unless all safety settings match. The current complete regression also gates login and read requests before transmission, so credentials cannot be sent without the isolated-run opt-in. The disposable-account login and its final GET check also require the isolation settings.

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
3. Run-local variables are cleared at normal completion and discarded when Runner ends. Remove any manually entered credential values and saved sensitive request history after an interrupted run; never export a populated environment.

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

Historical Postman evidence in `docs/postman-execution-results.json` predates this remediation. Do not present those historical runs as execution evidence for the new requests. For any unexecuted snapshot or UI-only run without CLI audit verification, mark the corresponding checks **NOT EXECUTED**. Current execution evidence is stored separately in `postman-automated-regression-results.json`. An offline safety test is not an API integration test.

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

## Login rate limiting during current collection runs

The current collection and harness preserve the default five-request/60-second IP budget. They wait instead of raising the limit. The older separate 100-request testing profile mentioned in dated security evidence is not used by this automated regression command. A shared or deployed backend must never be weakened to make a collection pass.

## Earlier Task 4 execution on 2026-11-19 (before Task 4.1)

The earlier Task 4 CLI run passed **91/91 requests and 520/520 Postman assertions**, with **0 failures, 0 skipped requests and 0 skipped assertions**. This includes a genuinely expired signed JWT and the default-policy 429/Retry-After case. The isolated harness additionally passed **117 database audit assertions over 16 rows** (6 CREATE, 4 UPDATE, 6 verification decisions). These 117 checks are separate from the 520 Postman assertions. Both the temporary backend and PostgreSQL stopped, owned temporary files were removed, and protected files remained unchanged.

The same execution task also passed the build, the complete database-free Jest suite (**268 tests / 22 suites**, including **55 offline collection-safety tests**) and the separate owned-PostgreSQL rollback suite (**28 tests**, none skipped). These test layers are reported separately. The desktop/web Runner interface and interactive `--serve` flow were not manually executed; the identical exported collection was executed through Newman. The UI optional expired-token scenario remains a documented skip unless the fixture is supplied.

## Verified Task 4.1 execution on 2026-11-19

The strengthened local collection passed **93/93 actual HTTP requests and 611/611 Postman assertions**, with **0 failed assertions, 0 skipped requests, 0 skipped assertions and no execution failures** on a newly owned and identity-verified disposable PostgreSQL cluster. The default login policy remained 5 requests per 60000 ms. The runner stopped its backend/PostgreSQL, removed the verified temporary directory and preserved private/untracked files.

The original ADMIN JWT produced 200 before demotion and 403 afterward on the same GET /api/v1/users endpoint; the harness checked the exact token bytes, verified signature/ADMIN claim, request order, distinct target and stored EDITOR role. Both independent duplicate cases returned 409 and inserted no unintended counterpart account. All six verification decisions were independently read back from PostgreSQL with matching status/reviewer/time/version. The existing **117 audit checks over 16 events** also passed and remain separate from Postman assertion totals. Stored-state checks are additional evidence, not claims based on PATCH response names.

The 611 count includes one shared recursive credential-exclusion case per HTTP response and therefore is not 611 independent business scenarios. Redundant no-token cases were removed. The security gain is the 200-to-403 discrimination, independent uniqueness failures, nested/value credential checks and actual stored-state comparison, not the larger total. Offline counterexample tests passed as part of **288 Jest tests / 23 suites** (75 targeted collection-safety/quality tests, including 20 quality cases). Build passed. No backend source, schema, shared database or teammate module changed. The 28-test rollback suite was not rerun in Task 4.1; earlier rollback evidence remains separate.

The latest 93-request revision was executed through Newman; the previously displayed desktop run was the earlier 91-request version (513 passed and one optional expiry skip). Re-import the revised local file before demonstrating Task 4.1 in the desktop/web Runner. There is no claim that this new UI revision was manually executed. CLI supplies the real expired-token fixture automatically; UI expiry remains an explicit optional skip when absent.

## Audit Log Viewer extension

The existing collection now includes 16 additional read-only audit requests, after user/verification mutations and before runtime cleanup. They check ADMIN access, current-role rejection with the original demoted ADMIN JWT, EDITOR/VERIFIER/VIEWER rejection, missing authentication, actual CREATE audit correlation, safe metadata, verification audit details, pagination, filters and invalid inputs. The same explicit isolated-environment opt-in remains mandatory for the complete collection. The creation response Request ID is kept only in a local runtime variable and cleared at the end. No extra database writes or exported credentials are introduced by this folder. Current counts are in postman-automated-regression-results.json; earlier counts in this guide describe their dated runs.
