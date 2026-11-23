# Qaryati — Local application handover

Developer: **Diala Samer Bakeer** · 2026-11-23

## Start from VS Code

Open the worktree folder, then use a PowerShell terminal:

```powershell
# Run from the repository root opened in VS Code.
npm.cmd run local:preflight:source
npm.cmd run local:start
```

Open **https://localhost:52517/**. The complete built frontend and existing backend share this HTTPS origin. The old Vite URL on port 5173 is not the configured login environment. PostgreSQL starts automatically if stopped; startup then performs database identity/ledger verification before launching the backend. Normal startup does not run migrations or reset data. Use `local:preflight` separately when that owned database is already running.

## First account / certificate

The owner confirmed that certificate setup and the first real ADMIN setup were completed, and manually exercised all four roles. This is an owner-reported operational update, not a new database inspection. Do not initialize the existing installation again or create replacement accounts. Later authorized accounts are created through the ADMIN User Management interface.

For a **fresh installation only**, certificate trust and first-ADMIN creation remain separate explicit approval gates. Bootstrap rejects any existing ADMIN, including a disabled one; it is not password recovery. Never send passwords in chat or put them in source. Follow [fresh installation instructions](local-runtime.md).

## Stop / restart

- In the terminal running the app, press **Ctrl+C** to stop frontend HTTPS and Backend.
- To stop its owned PostgreSQL as well: `npm.cmd run local:stop`.
- To restart: `npm.cmd run local:start`.
- Never delete the private runtime directory to restart or reset accounts.

State resides outside Git/OneDrive in `%LOCALAPPDATA%/Qaryati/runtime-d4a8b63ce2e8`. Keep its private configuration and keys; do not print, commit or upload them. The database is `qaryati_local_app`, independently owned and separate from the original `qaryati` database. Existing source and database records were not copied, deleted or modified. Existing official migrations are applied; no users, villages or sources were seeded. New heritage content must come through the team's legitimate supported workflows.

## Verified final implementation

- UsersService is byte-for-byte the submitted implementation, including original Argon2id hashing.
- AppModule retains the submitted inline migration list, with only the approved safe startup option added.
- Approved cookie-only browser-session restoration remains; existing Bearer APIs, CSRF, Origin, sessions, DB-backed RBAC, Audit, BIGINT handling, rate limiting and no-store remain.
- Approved Palestinian frontend source/assets matched the pre-environment backup (32 files).
- Submitted Mermaid fix synchronized without losing session documentation.
- PR #19 remote head remained `af71160273932cc1ea84dc40f558767995f5d6b3`; no commit/push/merge was performed.

## Historical successful checks — 23 November 2026, morning

| Category                                                                                                 | Result                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Backend and frontend TypeScript/build                                                                    | PASS                                                             |
| Complete Jest                                                                                            | 1456 passed, 62 suites                                           |
| Isolated PostgreSQL integration                                                                          | 175 passed                                                       |
| Local security/ACL + report-output                                                                       | 45 passed (21 + 24)                                              |
| Newman                                                                                                   | 132 requests, 855 passed assertions, 117 additional Audit checks |
| Chrome HTTPS security                                                                                    | 68 passed                                                        |
| Chrome HTTP cache                                                                                        | 41 passed                                                        |
| Real frontend Playwright workflows                                                                       | 17 passed                                                        |
| Frontend after PostgreSQL/NestJS restart                                                                 | 1 passed                                                         |
| Isolated local initialization, bootstrap concurrency/rollback, HTTPS/restart and complete backup restore | 1 integrated scenario passed, 16 recorded phases                 |
| Disconnected-service UI checks                                                                           | 4 passed                                                         |
| OpenAPI                                                                                                  | 16 operations matched                                            |

All successful runs listed in this historical table had zero failures/skips. See [current integration evidence](final-integration-evidence.md) for the later acceptance run; do not combine totals across runs. Earlier failed development attempts remain separate evidence; they were not overwritten. Test accounts and heritage fixtures existed only in disposable clusters, never the persistent database.

Local evidence root: `.tmp/validation/final-integration-017360642e104dc889c5b41bbb641ac3` (ignored; not a portable Git deliverable). Related reports: `frontend-integration-wXg1xj`, `local-runtime-436e0962-5648-4f1d-83c9-84d614415651`, `postman-3852f797-a40d-45ea-8572-a047a249b6db`, `chrome-security-tTXNAB`, `chrome-cache-6e0269ba-9819-4b0a-9b8a-4bab1deb8e3b`, `openapi-BWQAgM` under `.tmp/validation/`.

## Backups and limits

Verified pre-change source backup: the private external backup `frontend-runtime-before-20261123-090654-a7cbc5a37d2e449f914e4266272638be` (1040 verified files; node_modules reconstructible from lockfiles).

Optional refactor source is preserved outside active code at the private external backup `optional-refactor-preserved-f22281b3-c972-474e-a10e-e86e1c2777a0`.

Database backup after setup: `npm.cmd run local:backup`. Dumps are confidential and stay in the private runtime directory. Recovery must target a new independently verified database, never overwrite the original.

The shared village read API still uses numeric village IDs; the frontend blocks unsafe IDs. Review-status filtering is explicitly scoped to the displayed page because the existing shared query DTO rejects the global status parameter. No unsupported user-profile edit, password reset, public registration or device-list feature was invented. Public deployment, distributed rate limits and team migration review remain outside this local completion.

See [runtime details](local-runtime.md) and [endpoint integration coverage](../frontend/INTEGRATION.md). Do not commit/push/merge, modify PR #19 or run against the original database without explicit approval.

For verified stale-lock handling, use [the recovery procedure](local-runtime.md#stale-application-lock-recovery). For the university discussion, use [the isolated verification demonstration](verification-demonstration.md); never seed the persistent database with synthetic history.
