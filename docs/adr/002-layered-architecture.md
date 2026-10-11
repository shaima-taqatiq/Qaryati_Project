# ADR 002: Layered Backend Architecture

## Status
Accepted

## Context
The Qaryati API contains multiple responsibilities, including handling HTTP requests, validating input, applying business rules, and accessing the database. Mixing these responsibilities would make the application harder to test, maintain, and extend.

## Decision
We use a layered backend structure that separates responsibilities across modules, controllers, services, DTOs, and supporting components.

- **Modules** organize related functionality.
- **Controllers** handle HTTP requests and responses.
- **Services** implement business logic.
- **DTOs** define and validate request data.
- **Supporting components** handle shared concerns such as authorization, error handling, and mapping.

## Alternatives Considered
- **Single-layer implementation:** Places most logic in a few large components, making maintenance and testing harder.
- **More complex architecture:** Could provide additional separation, but would add unnecessary complexity for the current project scope.

## Consequences
- Responsibilities are easier to identify and test.
- Business logic can be maintained separately from HTTP handling.
- Team members can work on different modules with clearer boundaries.
- Developers must maintain clear boundaries between layers as the project grows.