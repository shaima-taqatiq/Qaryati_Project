# Future Refactoring

This document records improvements that may be implemented in future iterations.

## 1. Replace Temporary Authentication

The current header-based authentication mechanism is intended for development and testing.

**Future improvement:** Integrate proper authentication and derive user roles and user identity from verified credentials.

**Reason:** Client-supplied role headers are not secure enough for production use. A verified user identity is also needed to populate audit fields such as `created_by`.

## 2. Improve Database Configuration

Review connection pooling, production credentials, and environment-specific settings before deployment.

**Reason:** Production environments require secure and reliable database configuration.

## 3. Strengthen End-to-End Test Isolation

Village CRUD end-to-end tests currently remove test villages using a dedicated slug prefix. The local-authority mismatch test creates and removes its own temporary local authority.

**Future improvement:** Consider a dedicated test database or transaction-based isolation as test coverage grows.

**Reason:** Better isolation reduces the risk of test data affecting other tests or development data.

## 4. Expand API Test Coverage

Current Village CRUD tests cover creation, retrieval, updating, deletion, role authorization, validation, duplicate slugs, missing governorates, local-authority mismatch, pagination, sorting, and optimistic concurrency.

**Future improvement:** Add tests for request-ID propagation, malformed identifiers across all routes, database foreign-key deletion conflicts, and simultaneous updates using the same version.

**Reason:** Broader coverage improves reliability as the API grows.

## 5. Review Database Constraints and Indexes

Review foreign-key constraints, unique constraints, and indexes as the data model and query patterns evolve.

**Reason:** Appropriate constraints protect data integrity, while indexes can improve query performance when needed.

## 6. Add Audit Attribution

Village creation currently cannot reliably assign `created_by` from the temporary role-header authentication mechanism.

**Future improvement:** Populate audit fields from the authenticated user identity once proper authentication is implemented.

**Reason:** Audit records should identify a verified actor rather than relying on client-supplied role information.

## 7. Village Names Verification Workflow

Add a dedicated verification and rejection workflow for village names and name origins, including authorized reviewer actions and validation of status transitions.

**Why:** New records start as pending, and edits to verified records require review again. A dedicated workflow would make the review process clearer and easier to maintain.

## 8. Additional Village Names API Tests

Expand automated tests for partial period updates, missing source references, concurrent updates to name origins, and duplicate-name conflicts.

**Why:** These cases help protect data integrity and make future changes safer.

## 9. Source Validation Consistency

Review how source existence checks interact with database writes, especially when a source changes between validation and saving a record.

**Why:** Consistent validation and database constraints reduce the chance of storing references to unavailable sources.

## 10. Village Search Performance and Arabic Normalization

**Future improvement:** Evaluate PostgreSQL `pg_trgm` indexes if performance measurements show that partial-name searches become slow as the dataset grows.

**Reason:** Substring searches using `ILIKE` may become expensive on large datasets. Indexing should be guided by representative query plans and performance tests.

**Future improvement:** Evaluate Arabic text normalization for search, including common letter variations and diacritics, without changing the stored original names.

**Reason:** Users may search for the same village using different Arabic spelling conventions.

## 11. Deep Pagination

**Future improvement:** Measure the performance of offset-based pagination for deep pages and consider keyset pagination if it becomes a bottleneck.

**Reason:** Large offsets can require the database to scan and discard many rows. Keyset pagination may improve performance for sequential browsing, but changes the pagination contract and needs separate evaluation.
