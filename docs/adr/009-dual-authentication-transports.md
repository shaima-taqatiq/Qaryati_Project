# ADR 009: Dual Bearer JWT and Browser Cookie Authentication

## Status

_Renumbered from ADR 004 on 2026-11-27: the number 004 was also used by a P3 ADR. Content unchanged._
Accepted. Implemented and validated locally; browser authentication remains disabled by default. This is not a deployment or merge claim.

## Context
The existing API and automated Postman collection use Bearer JWTs. A future React client should not persist its access token in JavaScript-readable browser storage. Replacing Bearer would break existing clients, while silently accepting two identities creates ambiguity.

## Decision
Retain POST /api/v1/auth/login and its existing response. Add a separate browser flow under /api/v1/auth/browser. Browser login sets an HttpOnly cookie and returns safe user data, expires_in and csrfToken, never the JWT. AccessTokenService centralizes signing/verification; AuthService reuses credential verification and UsersService. Browser JWTs carry audience qaryati-browser and a random jti; they are rejected as Bearer. Cookie authentication rejects legacy Bearer JWTs. Protected requests containing both credentials return 401 without fallback. Cookie transport is enabled only through explicit configuration. Roles and enabled status are always reloaded from the database.

Swagger remains a Bearer demonstration client and deliberately omits cookies. OpenAPI describes both transports; cookie security schemes do not make Swagger a browser session client. The existing Postman collection remains Bearer-based.

## Alternatives Considered
- **Cookie-only replacement:** Simpler transport count, but breaks the established API contract and regression workflow.
- **Bearer-only browser storage:** Preserves API behavior but does not supply the required HttpOnly browser flow.
- **Automatic credential precedence:** Rejected because identity selection and CSRF protection would become ambiguous.

## Consequences
Two transports require explicit rejection and regression tests. They share JWT/account validation rather than duplicating business logic. HttpOnly does not eliminate XSS, hide tokens from developer tools, or make the legacy API a browser-only endpoint. Browser clients must deliberately use the browser flow. No teammate business module or schema change is required.

See [architecture](../authentication-architecture.md) and [verified evidence](../browser-auth-security-evidence.md).
