# Project Decisions

## 1. Shared API Error Model

The project uses a unified API error response model across all endpoints.

The model includes HTTP status, error code, message, request ID, timestamp, and request path. Validation errors additionally include field-level error details.

Internal exception details are not exposed to API clients.

**Why:** A consistent error format simplifies API consumption, debugging, and client-side error handling.

## 2. Database Schema Management

The project uses explicit SQL migrations to create and update the database schema. Initial reference data, including governorates, is inserted through a separate seed migration.

TypeORM's `synchronize` option is disabled.

**Why:** Explicit migrations provide controlled, repeatable database changes and reduce the risk of unintended schema modifications.

## 3. Layered Backend Structure

The backend separates responsibilities into modules, controllers, services, DTOs, and mappers.

* Controllers handle HTTP requests and responses.
* Services implement application logic and coordinate data access.
* DTOs define and validate incoming request data.
* Mappers convert between entities and API response objects.

**Why:** Separation of concerns improves maintainability, testability, and the ability to change one part of the system without unnecessarily affecting others.

## 4. Role-Based Authorization

The project defines the roles ADMIN, EDITOR, VERIFIER, and VIEWER. A roles decorator and guard enforce role requirements on protected endpoints.

A temporary header-based authentication mechanism is controlled by the `TEMP_AUTH_ENABLED` configuration flag.

**Why:** Centralized authorization keeps access-control rules consistent. The temporary authentication mechanism supports development and testing, but it is not a replacement for production authentication.

## 5. API Testing

The project uses unit tests to test individual components and end-to-end tests to verify API behavior, including authorization and HTTP responses.

**Why:** Testing at different levels helps detect logic errors and integration problems before changes are merged.
