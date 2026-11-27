> The unified Swagger UI covers all 84 controller operations. This demonstration focuses on authentication and review. Swagger deliberately demonstrates Bearer and omits cookies; do not use its Authorize cookie fields as a browser login mechanism. Browser auth remains disabled by default. The older validation snapshot below is historical; see [actual TASK 6 evidence](browser-auth-security-evidence.md).

# Qaryati API discussion demonstration

## Preparation

Use an independently provisioned disposable database and a backend connected exclusively to it. Confirm the actual backend database configuration; changing PORT alone does not establish isolation. Open `/api/docs` on that backend. The OpenAPI server `/` targets the same origin; use each path as published, including its prefix.

Prepare locally provisioned, enabled ADMIN, VERIFIER and VIEWER test accounts, and a fresh PENDING VillageName or NameOrigin linked to valid village/source fixtures. Keep credentials private. Do not use the shared or primary administrator for write demonstrations. Do not export populated Postman environments or screenshots containing credentials/tokens. Postman remains a separate testing tool; its write gates do not execute in Swagger.

## Demonstration sequence

| Step | Action | Expected result | Engineering point |
| --- | --- | --- | --- |
| Login | Execute `POST /api/v1/auth/login` with the disposable ADMIN credentials. | 200 with `access_token`, `token_type`, `expires_in` and a safe user object. | Authentication; no password/hash returned. |
| Authorize | Paste only the token into Authorize, then Apply credentials and Close. | Authorization shows as applied; protected operations use Bearer automatically. | JWT transport; no token hardcoded in the contract. |
| Users | Execute `GET /api/v1/users`; then `GET /api/v1/users/{id}` with an existing disposable user ID. | Both 200; list is a plain array and detail is a safe user object. | ADMIN-only user management; no pagination is claimed. |
| Unauthorized access | Remove authorization and execute `GET /api/v1/users`. | 401 with the standard error envelope. | A missing identity is rejected. |
| Insufficient role | Log in as the disposable VIEWER, authorize with its token and repeat `GET /api/v1/users`. | 403 with the standard error envelope. | An authenticated identity still needs the required role. |
| Verification | Log in as the disposable VERIFIER, replace the authorization token, and execute either verification PATCH with the fresh PENDING record ID and `{"status":"VERIFIED"}`. | 200 with the reviewed record. | RBAC plus a controlled PENDING-to-VERIFIED transition. |

A record can be reviewed only once, so provision a fresh PENDING record for another successful demonstration. Never present an expected 400, 401, 403, 404 or 409 negative-test response as a server malfunction.

## Optional short explanations

- Repeating the same review returns 409 because the record is no longer PENDING.
- A review ID of `9223372036854775808` returns 400; a valid absent ID returns 404.
- Current database role and enabled status are checked on protected requests; authorization does not rely only on the token's role claim.
- Supported reviews and user role/status changes write audit entries through the same transaction manager. GET /api/v1/audit-logs provides ADMIN-only safe audit inspection. Real rollback tests and current results are recorded in the later security evidence; they are not implied by a successful Swagger response.
- Authorization is cleared on refresh. Use Remove authorization when finished, and discard only the verified independent disposable environment through its provisioning procedure.

## Scope and evidence

The original demonstration covered eight operations across Authentication, Users and Verification. A Palestinian-inspired presentation uses local CSS; there are no external fonts or replacement API definitions. Build and all 161 Jest tests across 19 suites passed on 2026-11-19. The isolated Postman run passed 76 requests and 248 assertions; 66 actual responses covering all eight documented operations matched their OpenAPI response schemas and documented HTTP statuses. Negative cases intentionally include 400, 401, 403, 404 and 409. No forced 500 fault was tested, and other team modules and real rollback failure behavior are outside this evidence.
