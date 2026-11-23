# Qaryati final integrated validation — 23 November 2026

Developer: **Diala Samer Bakeer**

## Current executed acceptance

This document records the newly executed afternoon validation, not the older backend-only or morning integration runs. Counts describe different scopes and must not be added as if every assertion were an independent end-to-end test. The [sanitized machine-readable summary](final-integration-results.json) contains current source hashes and local-only evidence identifiers. No raw private test output is copied into this deliverable.

| Category                         | Actual result                                                  | Scope                                                                              |
| -------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| TypeScript                       | PASS                                                           | Root `tsc --noEmit --incremental false`; frontend TypeScript included in its build |
| Production builds                | Backend PASS; frontend PASS                                    | Existing Nest build and React/Vite build; no production database startup           |
| Full Jest                        | 1456 passed / 62 suites / 0 failed / 0 skipped                 | Standard safe suite                                                                |
| Isolated PostgreSQL              | 175 passed / 0 failed / 0 skipped                              | Transactions, rollback, BIGINT, sessions, locking and existing regressions         |
| Newman                           | 132 requests / 855 passing assertions / 0 failed / 0 skipped   | Real API contracts and unchanged 5/60 login policy                                 |
| Additional Audit probes          | 117 passed                                                     | CLI database integrity checks; separate from Newman assertions                     |
| Chrome HTTPS                     | 68 passed / 0 failed                                           | Actual Chrome, TLS1.3, cookies/CSRF/Origin/session/security                        |
| Chrome caching                   | 41 passed / 0 failed                                           | Actual Chrome HTTP caching; not a universal back-forward-cache guarantee           |
| React full-stack                 | 18 workflows + 1 restart test passed / 0 failed / 0 skipped    | Actual React + NestJS + PostgreSQL + Chrome HTTPS                                  |
| Local ACL/safety + report output | 45 passed / 0 failed                                           | Includes the 24 report-safety cases; no permanent database access                  |
| Final tool contract tests        | 8 passed / 0 failed                                            | VM unit fixtures and no-infrastructure rejection checks; not k6 execution          |
| OpenAPI                          | PASS: 16 operations; 165 validated examples; 96 cache policies | Current compiled controller/contract comparison; database not started              |

Executed commands, from the repository root:

```powershell
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm.cmd run build
npm.cmd run build --prefix frontend
npm.cmd test -- --runInBand --json --outputFile="<unique-ignored-run-directory>/jest.json"
node scripts/run-postgres-rollback.cjs
node scripts/run-postman-regression.cjs --allow-test-writes
node scripts/run-chrome-security.cjs --allow-test-writes
node test/security/sensitive-cache.browser.cjs
node frontend/scripts/run-integration.cjs --preflight-only
node frontend/scripts/run-integration.cjs --allow-test-writes
node --test test/security/report-output.test.cjs test/security/local-runtime.test.cjs test/security/local-acl.test.cjs
node --test test/security/final-validation-tools.test.cjs
node scripts/validate-openapi.cjs
```

The unique log root for this execution is `.tmp/validation/approved-final-d714c613bcfc4e168090ac8edfed0f07`. Final successful tool report directories under ignored `.tmp/validation/` are: `frontend-integration-lCgWL5`, `postman-a0bd358b-74fc-4162-bee6-4406a47a8aff`, `chrome-security-VRGKyI`, `chrome-cache-c83110e4-cf86-4953-93f9-1bdc998664d0` and `openapi-ZwPQvf`. These are local-only identifiers, deliberately not clickable fresh-clone links. The root command templates above show portable equivalents; use the recorded log root for the exact expanded Jest output argument.

## Verification acceptance closed

`frontend/integration/workflows.test.ts` adds actual VERIFIER login, a VERIFIED village-name decision and a REJECTED name-origin decision. Both are reloaded from real reads after refresh. ADMIN sees exactly one correlated Audit event for each, with the VERIFIER actor, exact target, operation, timestamp, PENDING before-state and final after-state. EDITOR/VIEWER writes are forbidden; repeated and invalid decisions return 409 and 400. The harness reads PostgreSQL and checks reviewer, exact target and one version increment relative to its initial value. Stored state is unchanged after actual PostgreSQL/NestJS restart. Existing real concurrent/rollback scenarios are covered by the 175 PostgreSQL tests; the UI test is not mislabeled as a concurrency proof.

The separate fixture village/source explicitly identifies isolated validation, not Palestinian history. The permanent application has not been populated or altered by these tests. See [the reproducible discussion](verification-demonstration.md).

## Failed attempts and what changed

Earlier attempts are retained, not overwritten: sandbox restrictions prevented Git OpenSSL's MSYS named-object access and some ACL/symlink probes. The same tests passed under authorized normal Windows execution; no security check was removed. While developing the new acceptance assertions, an Audit field expectation and an assumed initial version were corrected. The actual backend contract was unchanged. The final complete runs above pass; earlier failures are not presented as passes.

## Historical evidence and limits

- The morning `final-integration-017360642e104dc889c5b41bbb641ac3` run had 1456 Jest, 175 PostgreSQL, 132/855 Newman, 68 Chrome, 41 cache and 17+1 frontend tests. It remains historical, not overwritten.
- Earlier 1449-test and 836-test baselines remain dated history. The local initialization/backup-restore test (one integrated scenario, 16 phases) belongs to the earlier run and was **not rerun in this completion**; local-runtime implementation was not changed here.
- The owner reported completing real account/certificate setup and manual role testing. This completion did not independently query the permanent application database or recreate its accounts.
- At that integrated acceptance, k6 was unavailable. The prepared read/write script and its eight unit/guard tests do not constitute measured load results. The headed interactive demonstration is prepared but was not performed by a human in this run.
- Authentication and Audit performance reports retain historical measurements; see [performance provenance and commands](individual-performance-validation.md).
- The initially reported post-commit source-backup restriction was resolved in the separately approved limited correction below. A verified workspace-specific backup and the pinned migration baseline remain required.
- No deployment, Linux runtime, all-browser compatibility, distributed rate limit or full-team completion claim is made.

## Preservation and delivery

The submitted local backend snapshot remained clean at `af71160273932cc1ea84dc40f558767995f5d6b3`. Read-only `git ls-remote` failed with `Could not resolve host: github.com`; current remote/PR status could not be refreshed. No commit, push, merge or PR modification occurred. No application business logic, entity, historical migration, dependency or approved frontend visual asset was changed by this final acceptance work.

The workbook original remains external and unchanged. A [review copy](delivery/Qaryati_Traceability.updated-20261123.xlsx) changes 14 assigned cells only; [the exact change record](delivery/traceability-update.json) preserves before/after values and hashes. Other package parts are byte-identical, and styles, ownership and untouched values/formulas were verified unchanged. R32 remains in progress pending final submission review; no blanket secret-free certification is claimed.

See [delivery and shared review](final-integration-delivery.md), [operating instructions](LOCAL-HANDOVER.md) and [local safety](local-runtime.md).

## Final approved source-backup correction and scope freeze

After the integrated run above, the owner approved the narrowly scoped backup verifier correction. It accepts a verified snapshot at a full locally available descendant commit instead of requiring HEAD to equal the migration baseline. It verifies commit object type/ancestry and tracked-file coverage at the recorded commit. Migration baseline identity, checksums, registration order and database safeguards are unchanged.

Executed: syntax checks, source-only preflight, production build, and `node --test test/security/source-backup.test.cjs test/security/local-runtime.test.cjs test/security/local-acl.test.cjs test/security/report-output.test.cjs`. **55/55 passed, zero failures/skips**, including 10 new source-backup cases and the existing 24 report-safety tests. A sandbox attempt failed on symlink permissions; authorized normal Windows execution passed without weakening assertions. No database/browser suite was rerun for this filesystem/Git-read-only correction. The earlier 1456 Jest / 175 PostgreSQL / 132 Newman / 68 Chrome / 41 cache / 18+1 frontend results remain the executed integrated regression, not new counts from this correction.

The [delivery comparison](final-integration-delivery.md#frozen-production-code-comparison-with-submitted-backend) justifies all production-code changes against the submitted snapshot. Implementation is frozen after this fix. No further feature or refactoring is approved by this document.

## Separately approved k6 execution — 23 November 2026

After installation approval, k6 v2.4.0 executed the existing bounded authenticated Users read/write scenario:147 requests,120 iterations,241 passing checks, zero HTTP/unexpected errors. The isolated wrapper verified identity and clean shutdown/removal. This is later performance evidence, not a rerun of Jest/PostgreSQL/Chrome suites. The legacy k6 export included disposable session setup data; explicit sanitization removed it without changing any metric. See [measured results and privacy limitations](k6-authenticated-validation.md) and [sanitized metrics](k6-authenticated-validation.json). The production implementation and runner remain frozen.
