# ADR 003: Optimistic Concurrency Control

## Status
Accepted

## Context
Multiple users may attempt to update the same village record. Without concurrency control, one update could overwrite another user's changes without warning.

## Decision
We use optimistic concurrency control through a version field. Updates must provide the expected version of the record. If the submitted version is stale, the API rejects the update with a `409 Conflict` response instead of silently overwriting newer data.

## Alternatives Considered
- **No concurrency control:** Simpler to implement, but may result in lost updates.
- **Pessimistic locking:** Locks records during updates, but adds complexity and can reduce concurrency.

## Consequences
- Conflicting updates are detected explicitly.
- Clients must handle `409 Conflict` responses and refresh stale data.
- The implementation remains relatively simple without requiring record locks.
- The same approach should be applied consistently to other resources that need concurrency protection.