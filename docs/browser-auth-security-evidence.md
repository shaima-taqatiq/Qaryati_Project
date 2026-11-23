# Browser Authentication Security Evidence

> Historical Phase D/E evidence. For the regression executed after all four engineering audit fixes, see [Final security validation](final-security-validation.md).

## Verified Phase D execution (2026-11-20)

These are actual completed Phase D results, not newly executed database/browser tests during Phase E documentation work. The source application was unchanged by Phase D. Final runs had zero failed or skipped checks; preliminary automation diagnostics are retained in the source report rather than hidden.

| Executed check | Final result | Evidence boundary |
| --- | --- | --- |
| Complete Jest suite | 464 passed, 30 suites, 0 failed, 0 skipped | Includes unit and real HTTP tests; mocked-persistence tests are not described as PostgreSQL tests. |
| Production build | Passed, exit code 0 | Existing build command, no dependency installation. |
| Isolated PostgreSQL integration | 50 passed, 0 failed, 0 skipped | Actual PostgreSQL services, transaction rollback and read-only viewer cases. |
| Existing Newman regression | 109 requests; 702 passed assertions; 0 failed/skipped | Existing unmodified collection, Bearer API regression. |
| Additional SQL audit checks | 117 passed over 16 audit records | Reported separately from the 702 Postman assertions. |
| Verification stored-row checks | 6 successful read-backs | Actual status, reviewer, verification time and version queried after HTTP mutations. |
| Real Chrome / HTTPS | 61 passed, 0 failed, 0 skipped | Installed Chrome controlled through CDP, not HTTP mocks or a Playwright installation. |

Portable, sanitized source records copied byte-for-byte from the Phase D validation workspace:

- Consolidated report (historical local evidence; not distributed in this branch).
- Individual browser checks (historical local evidence; not distributed in this branch).
- Newman executions and PostgreSQL summary (historical local evidence; not distributed in this branch).

## Environment and isolation

Node 24.21.0, PostgreSQL 17.2, OpenSSL 3.5.9, Chrome 157.0.8103.80 and CDP 1.3 were used. Existing PostgreSQL integration and Newman ran on the same independently verified PostgreSQL process **and database**; only disposable test data was reset between suites, retaining migration/governorate seed state. Browser validation used a separate verified disposable database, unmodified production build, fresh Chrome profile and owned loopback HTTPS reverse proxy. The browser feature was enabled only in that child process. The independent regression backend demonstrated the default-off 404 behavior.

HTTPS was actual TLS 1.3 with AES_256_GCM. The temporary self-signed certificate was accepted by its exact public-key pin only in the disposable Chrome process. Windows trust stores were not changed and general certificate errors were not globally ignored. This proves local HTTPS/cookie behavior, not a public CA or production proxy deployment.

The real-browser process used the production security profile, Secure cookies and the unchanged five-per-minute login budget. No local-HTTP relaxation or higher testing quota was used. Both servers, browser profile, temporary databases and TLS private keys were cleaned up; .env, docs/Pull Reques, source/configuration files and dependencies remained unchanged. No shared database was accessed.

## Behaviors directly observed

- Browser login and session-CSRF responses contained no JWT. JavaScript could not read Set-Cookie or either HttpOnly cookie; Web Storage contained no authentication tokens.
- Actual stored cookies were HttpOnly, Secure, SameSite=Lax, Path=/ and host-only. Cookie expiry did not exceed JWT expiry. Chrome withheld the Secure authentication cookie over ordinary HTTP on the non-localhost test hostname.
- A deliberately expired JWT was rejected. A cookie with past expiry was removed by Chrome; the full 15 minutes was not waited out.
- Missing/forged CSRF blocked real writes; valid CSRF allowed account creation and both verification decisions. Login and logout CSRF were also exercised.
- An untrusted same-site Origin was rejected despite automatically attached cookies, and CORS prevented reading its response. A lookalike Origin could not invoke browser login.
- Bearer/Cookie conflicts and cross-transport token use were rejected. Current PostgreSQL role changes and account disabling affected the existing browser JWT immediately.
- Account creation, verification and role/status changes were correlated with actual database audit entries, acting account and response Request ID. The separate 50-test PostgreSQL suite supplied rollback evidence; a successful browser response alone is not a rollback proof.
- Swagger's real Authorize/Execute request carried Bearer, omitted the authentication cookie and received 200 while cookies existed in the browser. Authorization was not persisted in Web Storage.
- Alternating browser and Bearer login attempts produced five 401 responses followed by 429 and Retry-After, after waiting for the real budget window; security limits were not lowered.
- Logout returned 204, expired both cookies and made ordinary browser reads unauthenticated. A copied JWT remained usable until expiry/account checks, confirming the approved revocation limitation.

Preliminary attempts corrected a Swagger expand-button locator and a fresh-200 assertion encountering normal 304 cache revalidation. The final run used an uncached browser request and passed. No application fix was made to obtain that result. Do not sum repeated diagnostic attempts as additional unique security coverage.

## Not performed or not claimed

- Integration with a real React application: none exists in this repository.
- Public certificate, deployed proxy/ingress, HSTS, distributed throttling or production load validation.
- Other browsers, exhaustive XSS testing, browser extensions or production deployment certification.
- Separate Chrome sandbox Origin:null or missing-Origin write scenarios; these were covered by Jest unit/HTTP negative tests, not separately driven in Chrome.
- Natural waiting for the entire 15-minute cookie lifetime.
- Immediate server-side revocation or refresh-token rotation: not implemented.

## Reproduction and Phase E boundary

The repository's existing commands `npm.cmd test -- --runInBand`, `npm.cmd run build`, `npm.cmd run test:rollback`, and `npm.cmd run test:postman -- --allow-test-writes` remain available. The database runners provision/verify owned disposable environments; never point write-enabled tests at the shared database. Separate standard runner invocations create separate clusters, while the recorded Phase D orchestration deliberately shared one verified database between its integration and Newman phases.

The exact combined orchestration/CDP scripts remain in the local validation workspace outside this repository; the copied reports are portable evidence, not a self-contained browser replay harness. Reproducing that browser run on another machine needs an approved isolated harness, installed Chrome and local HTTPS tooling. No dependency installation is implied by this document.

Phase E changes documentation only. Its build/OpenAPI/Swagger checks and hashes are recorded separately in documentation validation (historical local evidence; not distributed in this branch); they do not re-date the Phase D database or browser runs.

The 61 Chrome checks predate the Phase E OpenAPI expansion. Phase E rechecked Swagger serving, metadata and controller alignment, not a new Chrome run with the expanded Authorize dialog.
