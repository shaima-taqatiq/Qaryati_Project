# Qaryati integrated contribution delivery

Developer: **Diala Samer Bakeer** · 23 November 2026

## Submitted and local boundaries

The submitted backend snapshot is `af71160273932cc1ea84dc40f558767995f5d6b3` (PR #19). Preserve it and its contributor history. This work adds the approved cookie-only `GET /api/v1/auth/browser/session`, the actual React frontend and a separately owned local runtime. Existing login bodies, 900-second JWTs, registered sessions, database-backed RBAC, CSRF/Origin, rate limiting, Audit and exact owned identifiers remain authoritative.

The active workspace/branch is an implementation workspace, not a publish instruction. The intended final submission branch is `feature/diala-backend-finalization`, subject to explicit integration approval. Do not publish the temporary implementation branch. Because the intended name has previously identified the submitted backend branch, first verify remote PR/branch status and agree how to preserve PR #19; do not blindly push this local work over that reference.

## Include and review together

| Group                           | Repository paths                                                                                                                                                                                                                        | Review requirement                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Frontend                        | `frontend/src/`, `frontend/public/`, `frontend/index.html`, `frontend/package.json`, `frontend/package-lock.json`, Vite/TypeScript/Playwright configs, `frontend/integration/`, `frontend/scripts/`, credits and frontend documentation | Include real assets/licenses and locked dependencies; exclude generated folders            |
| Session restoration             | `src/auth/browser-auth.controller.ts`, `src/auth/browser-auth.policy.ts`, `src/common/auth/jwt-auth.guard.ts`, `src/common/logging/person2-operation.ts`                                                                                | Shared security/route review; new read-only endpoint only                                  |
| Startup safety                  | `src/app.module.ts`, `src/main.ts`, `src/database/migration-startup.ts`, its spec, `tsconfig.json`, `package.json`                                                                                                                      | Team review: defaults remain compatible; launcher explicitly disables automatic migrations |
| Bootstrap and local environment | `src/users/bootstrap-initial-admin.ts`, `src/users/security/password-hashing.ts`, `scripts/local-runtime/`, `scripts/test-local-runtime.cjs`                                                                                            | No public registration, default password, secret config or automatic account creation      |
| Tests                           | Modified Swagger/browser security specs; local safety, ACL/runtime integration and final validation tool tests                                                                                                                          | Deliver fixtures and runners together; no populated environment exports                    |
| Documentation                   | Updated handover, architecture, API/OpenAPI, integration, evidence index, testing, contribution and delivery docs                                                                                                                       | Keep historical dates/counts separate from current results                                 |
| Traceability copy               | `docs/delivery/Qaryati_Traceability.updated-20261123.xlsx`, `docs/delivery/traceability-update.json`                                                                                                                                    | Review copy only; original external workbook and ownership remain intact                   |

The worktree already contains the submitted session entity/module and migrations. They are dependencies of the complete application but must not be duplicated as newly authored changes when preparing the incremental diff. No new migration is introduced by final acceptance work. The existing migration chain, equal timestamps and local pinned baseline need shared integration review; never rename or rewrite historical migrations as an incidental merge fix.

## Exclude

Never stage `.env`, secret runtime configuration, `%LOCALAPPDATA%/Qaryati/` state, PostgreSQL data, database backups, passwords/tokens, PEM/PFX/private keys, personal browser profiles, `node_modules`, `dist`, `.tmp`, generated reports or `docs/Pull Reques`. Optional historical evidence is not automatically selected. Existing deferred Docker/k6 infrastructure is not silently copied from another workspace. The bounded module-specific k6 source has now run in its owned temporary environment; include only [sanitized aggregate evidence](k6-authenticated-validation.md), never raw setup data. It does not certify full-team performance coverage.

The original backend delivery manifest is a dated earlier snapshot; it is not the file-count authority for this larger integrated contribution. Generate and review the exact current file list before staging. Shared paths do not imply exclusive authorship.

## Team dependencies

- Docker application-plus-infrastructure delivery and public deployment are team responsibilities; the Windows local runtime does not fulfill public hosting or full Docker acceptance.
- Official read/write load requirements need the team's workload and k6 or instructor-approved equivalent. The prepared module-specific workload does not certify complete project coverage.
- Village read APIs require valid authentication. Their numeric-ID contract and lack of global review-status filtering limit browsing; the frontend explicitly blocks unsafe IDs and labels page-local filtering.
- External provider integration and failure handling remain with their owners.
- Fresh-clone operation requires installed binaries/dependencies, the pinned migration baseline object and a separately verified source-backup manifest. The corrected backup verifier accepts an existing descendant commit with exact snapshot coverage and hashes, independently of the unchanged migration baseline. A private database installation is not portable by copying its config to another machine.

## Suggested review groups

1. Session-restoration endpoint and regression tests.
2. Frontend application, accessible design, real API integration and isolated acceptance.
3. Local startup/bootstrap/safety tools with their tests.
4. Documentation, traceability review copy and reproducibility tools.

No staging/commit/upload is authorized by this document. After branch/PR strategy and identity are explicitly approved, use a reviewed list of individual repository-relative file paths and stage each explicitly. Never use `git add .` or `git add -A`.

```powershell
git status --short --branch
git diff --stat
git diff --check
# Future approval only: run one explicit command per reviewed file.
# git add -- <reviewed-repository-relative-file>
git diff --cached --name-only
git diff --cached --check
# Future approval only, after checking identity and staged contents:
# git commit -m "feat(auth): restore secure browser sessions after refresh"
# git commit -m "feat(web): integrate Qaryati administration and verification"
# git commit -m "feat(local): add isolated persistent runtime safeguards"
# git commit -m "docs: finalize integration evidence and delivery guidance"
# git push --set-upstream origin feature/diala-backend-finalization
```

Do not execute the push unless the approved strategy confirms it cannot alter PR #19 unexpectedly. Author/committer identity must be verified as Diala Bakeer with the owner's verified email; retain Diala Samer Bakeer in project contribution documentation. No tool co-author trailers or history rewrite.

## Proposed PR description

**Title:** Qaryati: integrated authentication, administration and verification workspace

Diala Samer Bakeer's contribution integrates the approved Palestinian bilingual frontend with the existing backend security architecture. It adds narrowly scoped browser-session restoration, real user/role/status management, Verification decisions and Audit inspection, plus an isolated persistent local runtime and reproducible acceptance tools. Existing Bearer APIs and backend business policies are preserved.

Validation: see the dated [integration evidence](final-integration-evidence.md) for executed build, Jest, PostgreSQL, Newman and Chrome results. Verification acceptance uses explicitly synthetic isolated fixtures and proves persisted decisions/Audit across restart. A later bounded module-specific k6 run is documented separately with measured results, sanitized aggregates and explicit limits.

Review before merge: shared startup/guard changes, baseline/migration ordering, Windows prerequisites and team-owned village read contracts. This is individual contribution review, not production deployment certification. Preserve PR #19 and do not merge without team approval.

## Academic criteria and discussion points

| Official criterion             | Evidence to explain                                                                                       | Remaining boundary                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Architecture / REST, 25%       | Cohesive credential, token, session, guard and Audit responsibilities; compatible transport-specific APIs | Shared integration review                                                                                   |
| Performance / operation, 20%   | Controlled authentication benchmark and measured Audit index trade-offs; owned runtime and recovery       | Historical local measurements; Full-team workload/acceptance remains pending; bounded Users k6 run executed |
| Engineering process, 15%       | Preserved submitted work, reviewable diffs, focused tests and explicit delivery gates                     | No new commits/PR submission yet                                                                            |
| Database, 15%                  | Exact BIGINT, locks, atomic Audit, revocation transactions and reversible index                           | Production migration/deployment review                                                                      |
| Correctness / security, 10%    | Real negative HTTP tests, cookies/CSRF/Origin, current DB roles and rollback/concurrency                  | Chrome/local environment scope only                                                                         |
| Documentation / decisions, 10% | Current-versus-historical evidence, ADRs, updated traceability copy and reproducible commands             | Team acceptance of shared changes                                                                           |
| External API, 5%               | Explicit interface boundary, no invented attribution                                                      | Teammate-owned integration; not newly implemented here                                                      |

Present the invariants and failure cases before test totals: a JWT alone does not grant stale permissions; a revoked session cannot start a new authorized request; a Verification decision and Audit commit together; exact IDs never pass through unsafe Number conversion in owned flows. Explain why requests authorized before revocation may finish, why local measurements are not production capacity, and why the real database remains free of demonstration fixtures. No grade or bonus is guaranteed.

## Frozen production-code comparison with submitted backend

The comparison target is submitted commit `af71160273932cc1ea84dc40f558767995f5d6b3`. No additional implementation is planned after the approved source-backup correction.

| Production path changed or added locally        | Exact justification and compatibility                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/auth/browser-auth.controller.ts`           | Approved GET session restoration; returns existing safe user projection and session expiration, never a JWT                                       |
| `src/auth/browser-auth.policy.ts`               | Adds session to the browser-route type only                                                                                                       |
| `src/common/auth/jwt-auth.guard.ts`             | Makes the new session route cookie-only, reusing registered-session and current-account checks                                                    |
| `src/common/logging/person2-operation.ts`       | Fixed F19 operation identifier for the new route; no logging redesign                                                                             |
| `src/app.module.ts`                             | Strict optional migration-startup flag; original list/order and undefined=true behavior preserved                                                 |
| `src/main.ts`                                   | Optional loopback-only APP_HOST; historical binding remains when omitted                                                                          |
| `src/database/migration-startup.ts`             | Small parser for true/false/undefined; malformed values fail rather than silently enable writes                                                   |
| `src/users/bootstrap-initial-admin.ts`          | Explicit local CLI function with validation, original hashing policy, shared advisory lock and atomic Audit; no HTTP registration or startup seed |
| `src/users/security/password-hashing.ts`        | Bootstrap-only Argon2id helper; original UsersService remains unchanged                                                                           |
| `scripts/local-runtime/cli.cjs`                 | Explicit local operator commands and hidden account input, no default credentials                                                                 |
| `scripts/local-runtime/https.cjs`               | Local same-origin HTTPS/static proxy with fixed forwarding and security headers                                                                   |
| `scripts/local-runtime/runtime.cjs`             | Owned persistent cluster/process/backup lifecycle; final limited fix changes only source-backup commit eligibility/coverage                       |
| `scripts/local-runtime/safety.cjs`              | Read-only identity and permissions validation plus unchanged trusted migration checksums                                                          |
| `scripts/local-runtime/migration-baseline.json` | Pinned identity/checksums of existing migrations; not a new migration and unchanged by the final fix                                              |

Package changes add local commands only; dependency declarations and root lockfile are unchanged relative to submission. Root TypeScript excludes the separate frontend project; it does not loosen strict type checking. The new frontend has its own approved package/lockfile and build/test configuration. Its actual screen/client files and assets are enumerated in the inventory; their role is integration, not replacement of backend rules.

Read-only Git comparison returned no differences for existing AuthService, AccessTokenService, access-session implementation, UsersService, RolesGuard, Verification, Audit or historical migrations. Existing unit/HTTP and isolated PostgreSQL/Newman/Chrome results are the behavior evidence; this static comparison does not certify a public deployment. The source-backup correction does not alter any API or application security mechanism and therefore required no new database run. No approved visual source/asset was modified by that correction. Scope is frozen; Git submission and shared integration still require approval.

## Final performance evidence inclusion

Add `docs/k6-authenticated-validation.md` and `docs/k6-authenticated-validation.json` as the only new performance deliverables from this execution. The canonical metrics fingerprint matches the original export before token redaction. All raw output, private setup data and temporary database resources remain excluded from Git. A report scan found no retained JWT values or nonempty credential fields in the deliverable report JSON. The runner itself still exports setup data in future runs and must be reviewed/redacted before sharing; no code correction is included while scope is frozen.
