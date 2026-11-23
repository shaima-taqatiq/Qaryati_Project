# Access-token temporal validation

Both authentication transports use the same `AccessTokenService.verifyClaims` policy after cryptographic verification. No new authentication transport or public response field is introduced.

## Accepted time claims

- `iat` and `exp` are mandatory, nonnegative JavaScript safe integers representing UTC seconds since the Unix epoch (JWT NumericDate).
- `exp > iat`, and `exp - iat <= 900` seconds. Exactly 900 seconds is permitted.
- `iat <= floor(Date.now() / 1000) < exp`. There is no clock tolerance. An expiry equal to the current whole second is rejected.
- Missing, string, null, boolean, object, array, fractional, negative or unsafe claims are rejected with the existing safe HTTP 401 envelope. Signature, algorithm and expiration errors remain authentication failures.

Normal application-issued 15-minute tokens remain compatible. Previously hand-signed tokens without either required claim, with future issue dates or with longer lifetimes are intentionally rejected. This does not introduce an issuer or a Bearer audience, change Authorization header parsing, or change signing policy.

## Existing security boundaries

HS256 verification, canonical positive decimal-string BIGINT subjects, Browser audience and UUID session identifiers, Bearer audience rejection and transport conflict rules remain in place. The guard still reloads the current database account for role and enabled-status decisions. No JWT role claim grants permission independently of that account. Cookie, CSRF, Origin, rate limit, credential-work mitigation and no-store policies are unchanged.

## Validation evidence

See [separate execution evidence](evidence/jwt-temporal/validation-summary.json). Historical evidence is preserved. Real signed fixtures and a controlled millisecond clock cover the 900/901-second lifetime boundary, future issue time, expiration boundaries and malformed claims for both transports. Isolated PostgreSQL HTTP tests also verify safe 401 responses, Request ID, no-store and rejection before user lookup. The existing full database, Newman and real Chrome/HTTPS harnesses exercise normally issued tokens and current database-backed authorization.

## Limitations

This bounds the declared token lifetime; it does not provide immediate revocation, refresh tokens, issuer validation or a new Bearer audience. Zero tolerance requires synchronized server clocks. Valid shorter-lived tokens are allowed. The existing JWT library's optional `nbf` handling is unchanged. Browser authentication remains disabled by default. Test HTTPS uses a local certificate; it does not validate production infrastructure.
