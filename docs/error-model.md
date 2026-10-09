# API Error Model

The API returns a consistent JSON error response for failed requests.

## Response fields

- `statusCode`: HTTP status code.
- `code`: stable application error code.
- `message`: human-readable error summary.
- `requestId`: request correlation identifier when available.
- `timestamp`: time at which the error response was generated, if provided by the active error handler.
- `path`: request path, if provided by the active error handler.
- `fieldErrors`: optional array of validation errors, each containing a field and message.

Only fields actually emitted by the active error handler should be relied on by clients.

## Common status codes

| Status | Meaning |
|---|---|
| 400 | Invalid request data or unsupported query parameters |
| 401 | Authentication is missing |
| 403 | The authenticated role is not allowed to perform the operation |
| 404 | The requested resource does not exist |
| 409 | A uniqueness conflict, foreign-key conflict, or stale version prevents the operation |
| 422 | A business rule or submitted reference is invalid |
| 500 | An unexpected server error |

## Validation errors

Validation failures use the `VALIDATION_ERROR` code and may include `fieldErrors` to identify invalid request fields.

## Security

Raw database errors and internal exception details should not be exposed to API clients. Clients should use the HTTP status and stable error code rather than parsing database messages.
