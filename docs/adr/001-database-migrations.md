# ADR 001: Database Schema Management with SQL Migrations

## Status
Accepted

## Context
The project requires a consistent and maintainable database schema across development environments. Automatically synchronizing the database schema with TypeORM entities may introduce unintended schema changes when the application starts.

## Decision
We use explicit SQL migration files to create and update the database schema. TypeORM migrations are enabled, and automatic schema synchronization is disabled using `synchronize: false`.

## Alternatives Considered
- **TypeORM automatic synchronization:** Simpler during initial development, but may cause unintended schema changes.
- **Manual database changes:** Flexible, but difficult to reproduce and track consistently across team members.

## Consequences
- Schema changes are explicit and version-controlled.
- Database setup and schema changes are easier to reproduce.
- Developers must create and maintain migration files when the schema changes.
- Migration execution must be tested before merging database-related changes.