# ADR 011: Browser Session Lifetime and Deferred JWT Revocation

## Status

_Renumbered from ADR 006 on 2026-11-27: the number 006 was also used by a P3 ADR. Content unchanged._

**Superseded for the current local implementation — 2026-11-21.** The replacement decision is the PostgreSQL-backed Access Session Registry documented in [Access Session Management](../access-session-management.md). Team integration and deployment approval remain pending.

The replacement requires an active registered session for both transports, revokes the current session on logout, revokes all sessions on logout-all or account deactivation, and does not restore revoked sessions on reactivation. The 900-second lifetime, no-refresh-token policy, CSRF and Cookie protections remain. Requests already authorized may finish after revocation.

**Historical record:** The original status was "Accepted for the current project scope. Immediate server-side revocation requires a separate approved decision." The Context, Decision, Alternatives and Consequences below retain that original reasoning; statements about cookie-only logout or old-token reuse describe the former design, not current behavior.

## Context

The backend already issues 900-second access JWTs. Cookie transport changes delivery, not the fundamental lifetime or revocation properties of a signed token. Introducing refresh rotation or persistent sessions would expand security, storage and operational scope.

## Decision

Keep HS256 access JWTs with a 15-minute lifetime. Browser cookies and session CSRF do not outlive JWT expiry. Login creates a fresh random jti; it binds CSRF but is not a revocation database. No refresh token is issued. Browser logout is a CSRF-protected POST returning 204 and expiring both cookies with matching scope. It does not add a logout audit event or revoke copied JWTs.

Every protected request still checks the account in PostgreSQL. Disabled or missing accounts are rejected and role changes take effect immediately. Re-enabling an account can make an unexpired old token usable again. The client must log in again when its JWT expires.

## Alternatives Considered

- **Shared revocation/session store:** Could provide immediate logout revocation, but needs explicit persistence, expiry, availability and deployment decisions.
- **Token-version column:** Requires schema/migration approval and changes to validation; not introduced here.
- **In-memory blacklist:** Not presented as a production revocation solution because it is lost on restart and not shared across instances.
- **Refresh tokens:** Deferred; secure rotation and reuse detection would be a distinct feature.

## Consequences

Cookie clearing terminates ordinary browser use but is not theft recovery. A copied JWT can remain valid until expiry unless account checks reject it. This limitation is explicit in the API contract and was demonstrated in real-browser validation. An internet production deployment requiring immediate session revocation needs another approved phase, not a documentation claim.

See [Phase D evidence and limitations](../browser-auth-security-evidence.md).
