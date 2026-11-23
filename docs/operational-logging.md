# Scoped structured operational logging (F19)

## Scope and schema

CommonLoggingModule exports OperationalLoggerService independently of authentication. AppModule imports it; RequestIdMiddleware receives it through Nest dependency injection, and bootstrap passes it to the existing HttpExceptionFilter. No teammate controller/service or persistent Audit operation is changed. Existing Nest startup logs are not replaced or claimed to use this event schema.

Each operational event is one JSON line with exactly timestamp (ISO UTC), level, event, requestId, operation, statusCode and durationMs. Operation identifiers come from the fixed allowlist in person2-operation.ts, covering the 15 currently documented operations and implicit HEAD for GET routes. Other routes, Swagger and unsupported methods are not observed. Paths are inspected only to select a constant identifier: raw/original URLs, query strings and parameters are never serialized. originalUrl is needed because Nest's mounted middleware can strip req.path; it is not an output field.

Levels: info for normal completions and expected validation/conflict/not-found responses; warn for 401/403/429 and closed connections; error for 5xx. Event names are http.request.completed, http.request.closed and http.server_error. A 500 diagnostic is a fixed classification, not a serialized exception or a claim about its underlying cause. Its durationMs is zero (not an exception-latency measurement).

## Correlation and completion

The existing Request ID validation, generation, response header and AsyncLocalStorage lifetime are unchanged. The observer captures that request's ID; the logger revalidates it and can use a valid current context ID if unavailable. A safe supplied ID is opaque correlation, not trusted identity or proof of uniqueness; clients must not put credentials in it.

One shared WeakSet and per-response completion latch prevent duplicate completion attempts from middleware, filter fallback, finish, close and request-aborted notifications. Listeners are removed after the first terminal event. A closed connection before headers has statusCode=null; no HTTP 499 response is invented. A separate fixed 500 diagnostic may accompany the single terminal event. The filter also observes early parser failures that never reached RequestIdMiddleware: the log may have requestId=null and its duration starts at the fallback, while the existing HTTP envelope remains unchanged.

Exactly-once means one terminal logging attempt for an observed request in the running process, not guaranteed delivery to a collector. Process termination, output failure and intentional backpressure drops can lose events.

## Data minimization and failure isolation

The logger reconstructs its own allowlisted record; it never receives a Request, response body or Error object. No passwords, hashes, JWTs, cookies, authorization headers, body fields, email/IP addresses, raw exception messages/stacks, or SQL parameters are emitted. Fixed operation/event values and validated request IDs prevent CRLF/log injection; JSON encoding adds an independent boundary. Duration is a finite integer clamped to 0..86400000 ms, status is 100..599 or null, and serialized records must fit within 1024 UTF-8 bytes. Unknown operation IDs are dropped, not echoed or truncated.

The default output uses Node Console with ignoreErrors=true. Synchronous construction/output failures are caught without recursive logging; the console transport ignores stream-write errors. An unavailable or backpressured default stdout/stderr drops the event and increments a bounded in-process counter exposed by droppedEventCount. No custom retry, queue, database write, or file persistence is introduced. A supplied test output is responsible for its own transport-health behavior; exceptions remain contained. The counter is best-effort and does not acknowledge collector delivery or every asynchronous output loss. Platform stdout/stderr may still block during writes; no zero-latency guarantee is made.

Operational logs describe request outcomes. Security observations such as 401/403/429 do not establish the reason for rejection or prove an attack. They do not introduce persistent LOGIN_FAILED events. AuditService continues to store selected business changes and safe before/after values using the mutation's transaction; an Audit failure still rolls back the mutation. Operational logging failure never changes HTTP or that transaction policy.

## Production operations and limits

Send stdout/stderr to a restricted deployment log collector. Agree retention, rotation, access controls, deletion and incident access with the team; no retention duration or production collector is configured here. Use UTC timestamps plus request IDs, and account for clock synchronization and process-local dropped counters. Protect log access even though payloads are minimized. Multiple replicas need deployment-level collection; this is not distributed tracing or shared rate limiting. Default Nest logs and third-party libraries remain outside this scoped schema and need a separate policy before production certification.

## Validation

Focused tests cover JSON/allowlists, levels, injection/redaction, duration/status bounds, output failure/backpressure, concurrent correlation, production module middleware wiring, normal/error/aborted completion, early-parser fallback, unchanged HTTP/security headers, and absence of extra Audit writes. HTTP fixtures use real guards and local HTTP connections with mocked persistence, not PostgreSQL or Chrome. Existing Request ID, error, Auth/JWT, Cookie/CSRF, Users, Verification, Audit and cache tests provide regression coverage. See the separately dated ignored F19 execution summary for exact commands and counts; older evidence is not overwritten.
