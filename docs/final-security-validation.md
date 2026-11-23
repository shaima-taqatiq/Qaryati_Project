# Final Authentication, Users, Verification and Audit Validation

Execution date: **2026-11-20**. Scope: Person 2 Tasks 1–6 and the four approved engineering audit fixes. **Result: PASS for the executed local validation.** This is not whole-team completion or production deployment certification.

All results below were executed after the BIGINT identity, audit-date, sensitive-response caching and HTTP 415 fixes. Application source, tests, security configuration and tooling were not changed during this validation. Only validation evidence and its documentation were refreshed. Previous Phase D/E reports remain historical snapshots.

## Results and primary evidence

| Category | Current result | Evidence |
| --- | --- | --- |
| Production build | Exit 0 | [Summary and compiled artifact hash](evidence/final-security-validation/validation-summary.json) |
| Complete Jest suite | 592 passed; 33 suites; 0 failed/skipped/todo | [Sanitized per-suite results](evidence/final-security-validation/jest-results.json) |
| Isolated PostgreSQL integration | 91 passed; 0 failed/skipped | [Integration and cleanup](evidence/final-security-validation/postgres-results.json) |
| Existing complete Newman collection | 109 requests; 702 passed assertions; 0 failures/skips | [Request names/statuses and database read-backs](evidence/final-security-validation/newman-results.json) |
| Additional isolated audit verification | 117 checks; 16 records: 6 CREATE, 4 UPDATE, 6 review | Same Newman evidence; these are separate SQL checks, not extra HTTP requests |
| Verification persistence | 6 actual record read-backs | Same Newman evidence; not inferred from PATCH responses |
| Existing Chrome/HTTPS security checks | 61 passed; 0 failed/skipped | [Browser security report](evidence/final-security-validation/chrome-security-results.json) |
| Cache-enabled Chrome/HTTPS checks | 41 passed; 0 failed/skipped | [HTTP-cache report](evidence/final-security-validation/chrome-cache-results.json) |
| OpenAPI 3.0.3 | PASS; 12 operations match actual compiled controllers, roles and success status codes | [Documentation validation](evidence/final-security-validation/openapi-results.json) |

Counts overlap across validation categories and must not be added together as a number of unique tests. The complete Jest suite is the requested repository regression gate; passing shared/teammate test files is not an assessment that unfinished teammate features are complete.

## Commands and reproduction boundary

Commands were run from the project root unless explicitly described as local validation workspace commands:

```powershell
npm.cmd run build
npm.cmd test -- --runInBand --json --outputFile <local-validation-workspace>/jest-results.raw.json
npm.cmd run test:rollback
node scripts/run-postman-regression.cjs --allow-test-writes
$env:QARYATI_CACHE_REPORT='<local-validation-workspace>/chrome-cache-results.json'
node test/security/sensitive-cache.browser.cjs
```

The existing full security browser harness was copied into the local validation workspace and executed as `node final-person2-validation/run-chrome-security.cjs` from its parent workspace. Only its output filename was changed, preserving the historical Phase D report. It uses an absolute project path; its SHA256 is retained in the summary. The existing documentation validator was reused as a validation-only local copy, `node final-person2-validation/validate-openapi.cjs`, without the obsolete Phase E source-freeze restriction or historical-report writer. It checks the current implementation rather than relabeling old test results. These two orchestration copies are not repository-portable commands; replay elsewhere requires arranging the local workspace and project path. The repository PostgreSQL/Newman/cache runners are directly available.

Installed Node 24.21.0, PostgreSQL 17.2, Newman 6.2.3, Chrome 157.0.8103.80 and existing OpenSSL were used. No dependencies or certificates were installed. Newman and the full browser security harness deliberately wait for the unchanged login budget to expire rather than increasing it.

## Isolation and security boundaries

- Each database-backed harness owned a separate new PostgreSQL process/database. Database name and actual PostgreSQL data directory were checked before application startup or writes. No shared team database was used.
- Child backends used explicit runtime settings and disposable working directories, avoiding the project's `.env`. All passwords, JWT signing keys, test tokens and database credentials were generated for the test process and were not exported into the evidence.
- Browser authentication was explicitly enabled only in disposable child processes. The application default was not changed.
- The production login budget remained five attempts per 60 seconds per IP. The full Chrome run verified the shared budget across Bearer and browser login, including Retry-After.
- Chrome used real local TLS 1.3 and ephemeral certificates pinned by their exact SPKI in a fresh disposable browser profile. General certificate errors were not ignored and Windows trust stores were not changed.
- All temporary backends, browsers, PostgreSQL processes, certificates, profiles and database directories were stopped/removed. Cleanup results are present in each live report.
- `.env`, `docs/Pull Reques` and the shared PostgreSQL BIGINT parser remained unchanged. No Git write operation was performed.

## What the current tests prove

1. **Exact identity:** adjacent ADMIN/VIEWER BIGINT IDs above Number.MAX_SAFE_INTEGER stay distinct through actual PostgreSQL reads, login, JWT subjects, DB-backed permissions, browser cookies, user writes and audit attribution. A large generated ID and failed-audit rollback are covered.
2. **Audit dates:** malformed/unsupported timestamps and invalid offsets are rejected before constructing Audit SQL. Inclusive bounds, equivalent instants with different offsets, Gregorian leap dates, year boundaries and microsecond differences work against actual PostgreSQL.
3. **Sensitive caching:** HTTP success and rejection paths retain no-store/Pragma for Bearer and Cookie authentication. The cache probe keeps Chrome HTTP cache enabled and proves a cacheable positive control works. Users/Audit reads reach the backend again; after logout both ordinary and force-cache requests return 401, and cache-only requests miss.
4. **HTTP 415:** HTTP integration requests to browser-login, user and verification endpoints use production guards and isolated PostgreSQL; they return status 415 with UNSUPPORTED_MEDIA_TYPE, JSON required, matching Request ID and no-store, without a database mutation. This is not a separate Chrome 415 probe. Other established error mappings remain covered.
5. **Existing behavior:** Argon2id/HS256 authentication, current database roles/status, credential conflicts, CSRF/Origin rejection, cookie attributes, request correlation, audit transactions/viewer and verification persistence continue passing. Newman reuses the original ADMIN JWT after demotion and observes 200 before versus 403 after, proving the stale role claim is not authoritative.
6. **Swagger:** real Chrome Authorize/Execute continues to use Bearer without automatically attaching authentication cookies. Documentation includes the corrected error enum, all six 415 examples, and cache-policy headers on all 76 documented responses. Validation resolved 256 local references, performed 132 schema/example checks and validated seven examples using actual compiled DTOs. The official OpenAPI schema was checked using already installed Ajv with explicit draft-04 bound adaptation.

## Limitations and readiness

No defect or regression was observed in the executed scope. All required validation categories ran; none was replaced with historical passing counts. Evidence includes hashes of the current collection, blank environment, OpenAPI specification, relevant source/test/tooling files and the compiled main artifact.

The following are outside the proven boundary:

- No React frontend integration or DOM/back-forward-cache restoration test. HTTP cache is distinct from the browser's saved page state; no-store does not erase previously cached data or application-managed state.
- Chrome only; no public CA, deployed ingress/CDN/proxy, distributed throttling, production load or exhaustive XSS certification.
- Missing/null Origin negative cases were exercised by Jest, not separate real Chrome sandbox scenarios.
- Expiration was verified with expired JWT/cookie fixtures, not by waiting the full natural 15-minute lifetime.
- Cookie-clearing logout does not immediately revoke copied JWTs. Refresh tokens and a shared multi-instance rate-limit store remain outside the implemented design.
- The full Chrome security harness disables HTTP cache; it makes no cache claim. The separate cache-enabled probe supplies that evidence.

**Readiness:** the executed Person 2 implementation passes the final local regression gate and is ready for the owner's review before any approved Git/submission step. This does not declare unfinished teammate work complete, guarantee an academic grade or authorize a commit, push, merge or PR.
