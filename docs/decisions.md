# Project Decisions

## Shared API Error Model

The project uses a unified API error response model across all endpoints.

The model includes HTTP status, error code, message, request ID, timestamp, and request path. Validation errors additionally include field-level error details.

Internal exception details are not exposed to API clients.