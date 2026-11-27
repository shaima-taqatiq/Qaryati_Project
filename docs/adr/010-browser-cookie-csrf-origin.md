# ADR 010: Browser Cookie, CSRF and Origin Protection

## Status

_Renumbered from ADR 005 on 2026-11-27: the number 005 was also used by a P3 ADR. Content unchanged._
Accepted. Browser authentication remains opt-in and is not enabled in the repository's default configuration.

## Context
Browsers automatically attach cookies, so adding HttpOnly alone would introduce CSRF risk. Login and logout also need protection. Different ports can be different Origins while cookies remain host-scoped; SameSite alone cannot replace Origin and CSRF validation.

## Decision
Use production __Host-qaryati_access and __Host-qaryati_csrf cookies with HttpOnly, Secure, SameSite=Lax, Path=/ and no Domain. Require HTTPS, exact trusted Origins and an independent CSRF signing secret. Origin matching includes scheme, host and port; prefix matches, null and missing write Origins are rejected. Only same-origin GET bootstrap has the implemented missing-Origin exception.

CsrfService issues signed double-submit values. Login uses a random signed pre-auth value lasting at most 300 seconds. Successful login replaces it with a value bound to the browser JWT jti, capped by JWT expiry. The client receives the matching non-JWT value in JSON and sends X-CSRF-Token; the cookie remains HttpOnly. BrowserCsrfGuard checks equality, HMAC, purpose, expiry and session binding for cookie-authenticated writes, including login and logout. Tokens never belong in URLs, Request IDs or logs. Browser authentication errors omit query strings.

The global guard covers existing state-changing controllers without editing teammate modules. Bearer-only requests retain their existing behavior. One LoginRateLimitGuard budget spans both login methods: five attempts per 60 seconds per IP per process by default. A second endpoint must not create a second budget. Trusted proxies are explicit IP/CIDR configuration, never arbitrary forwarding headers. Local HTTP is a separate explicit development/test profile restricted to loopback, using different cookie names.

## Alternatives Considered
- **SameSite-only:** Rejected; it is defense in depth, not complete CSRF protection.
- **Unsigned double-submit:** Rejected in favor of integrity and session binding.
- **Persistent CSRF sessions:** Deferred; the implemented signed-cookie flow needs no new database table.

## Consequences
Allowed Origins and proxy ingress are deployment responsibilities. CSRF tokens are not one-time-use and do not defeat same-origin XSS. Local pinned-certificate validation is evidence of HTTPS behavior, not public PKI certification. Multi-instance throttling remains a separate deployment decision.

See [configuration and flows](../authentication-architecture.md).
