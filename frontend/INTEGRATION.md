# Qaryati integration coverage

Developer: **Diala Samer Bakeer**

The production entry is `src/main.tsx` → `ProductApp`. Data is read from actual APIs; there is no authenticated preview bypass, fabricated statistic, activity list or account. The former disconnected UI remains an unbundled design reference. The approved Palestinian design is preserved.

## API-to-interface mapping

| Existing API                                          | Interface                                    | Integration and verification                                              |
| ----------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------- |
| POST `/api/v1/auth/login`                             | API clients only                             | Bearer contract preserved; Newman and real HTTPS checks                   |
| POST `/api/v1/auth/logout`                            | API clients only                             | Bearer-only revocation preserved; Newman and security regressions         |
| POST `/api/v1/auth/logout-all`                        | Account security confirmation                | Real browser request revokes independent sessions                         |
| GET `/api/v1/auth/browser/csrf`                       | Central request client                       | Login/session purposes; signed tokens remain in memory                    |
| POST `/api/v1/auth/browser/login`                     | Login form                                   | Valid/invalid/disabled accounts; no JWT in JSON or Web Storage            |
| GET `/api/v1/auth/browser/session`                    | Session provider and refresh                 | Approved cookie-only extension; safe current user and original expiration |
| POST `/api/v1/auth/browser/logout`                    | Sidebar confirmation                         | Real revocation, then sign-in screen                                      |
| GET `/api/v1/users`                                   | Legacy API clients                           | Array contract unchanged and regression-tested                            |
| GET `/api/v1/users/paginated`                         | Users filters/table; ADMIN count             | Actual server pagination/search/role/status/sort                          |
| POST `/api/v1/users`                                  | Add user dialog                              | Actual creation, duplicate 409, PostgreSQL persistence                    |
| GET `/api/v1/users/:id`                               | Manage-account dialog                        | Fresh exact-ID safe read before editing                                   |
| PATCH `/api/v1/users/:id/role`                        | Role confirmation                            | DB-backed role change; signed-in browser role refresh verified            |
| PATCH `/api/v1/users/:id/status`                      | Activate/deactivate confirmation             | Real status update and session invalidation                               |
| PATCH `/api/v1/verification/village-names/:id/status` | Knowledge review                             | Real decision, HTTP/Audit Request ID correlation and stored result        |
| PATCH `/api/v1/verification/name-origins/:id/status`  | Knowledge review                             | Real decision and stored result                                           |
| GET `/api/v1/audit-logs`                              | Audit filters/table/details; recent activity | ADMIN-only, server pagination, allowlisted before/after values            |

Teammate-owned village/name/origin GET APIs supply the review browsing context. Their services/entities were not modified. Their current strict query validation rejects `dataStatus`; the frontend sends page/size and labels its local filter **Review status on this page**, without pretending to expose a global pending queue. Numeric IDs above JavaScript's safe range cannot be safely browsed through those shared read contracts; the UI blocks decisions on unsafe read identifiers. Owned authentication, Users, Audit and Verification writes preserve exact strings.

Unsupported profile editing, user deletion, public registration, password reset and active-device listing have not been invented. UI roles guide presentation; PostgreSQL-backed backend guards remain authoritative. Empty results produce empty states.

## Executed integration baseline — 2026-11-23

These results predate the new persistent-runtime implementation; they are not presented as validation of that new tooling:

- 1,449 Jest tests / 61 suites passed.
- 175 isolated PostgreSQL integration tests passed.
- 132 Newman requests / 855 assertions plus 117 Audit checks passed, with unchanged 5/60 login policy.
- 68 Chrome/HTTPS security checks and 41 HTTP-cache checks passed.
- 17 real frontend Playwright workflows plus one workflow after PostgreSQL/NestJS restart passed; zero skips/failures in the successful final run.
- Four disconnected-service UI checks passed. TypeScript and both production builds passed.
- OpenAPI matched 16 controller operations. Existing operations were compared structurally and unchanged apart from the approved new session path/schema.

Local-only evidence directories (ignored, not portable deliverables): `.tmp/validation/frontend-integration-Gqtct3`, `postman-35f226a8-06cb-456e-8384-3dae10fb4ee7`, `chrome-security-zUBGXI`, `chrome-cache-3f29c78d-c33f-4586-bdcb-711fd7f17ad3`. The final backend JSON was `.tmp/frontend-final-backend-jest-20261123.json`. Earlier failed development attempts remain separate and were not overwritten.

## Safety and remaining deployment boundary

Test accounts, villages and sources exist only in owned disposable clusters. The persistence check actually stopped/restarted PostgreSQL and NestJS and then read the created account, decisions and Audit through the real UI. It did not seed a final application database or claim production deployment readiness. Successful test reports recorded owned process shutdown and removal of temporary credentials/data.

The persistent local environment is documented separately in [local runtime](../docs/local-runtime.md). Its first real ADMIN and certificate setup were subsequently reported complete by the owner. Fresh installations still require explicit approval for both actions; never reinitialize an existing installation. No source change to PR #19, main, historical migrations or original databases is authorized by running these tools. Chrome/axe checks do not certify all browsers, all screen readers, production certificates or public deployment.

## Current acceptance and integration boundary

See the [dated final integration evidence](../docs/final-integration-evidence.md) for newly executed results, exact commands and local report identifiers. The additional VERIFIER acceptance case approves an isolated name, rejects an isolated origin, reloads both, checks immutable target/actor/request correlation through ADMIN Audit, rejects EDITOR/VIEWER attempts and checks 400/409 transitions. The harness directly reads PostgreSQL, verifies one version increment and one Audit event per decision, then compares state across a PostgreSQL/NestJS restart.

The optional [interactive demonstration](../docs/verification-demonstration.md) uses a fresh temporary database and disposable accounts; its preparation is not itself a passing manual test. No production UI, visual asset or backend business method was changed by this acceptance addition.
