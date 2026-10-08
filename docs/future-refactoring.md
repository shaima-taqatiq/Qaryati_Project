# Future Refactoring

This document records improvements that may be implemented in future iterations.

## 1. Replace Temporary Authentication

The current header-based authentication mechanism is intended for development and testing.

**Future improvement:** Integrate a proper authentication mechanism and derive user roles from verified identities.

**Reason:** Client-supplied role headers are not secure enough for production use.

## 2. Improve Database Configuration

The database connection currently uses the project's environment configuration.

**Future improvement:** Review connection pooling, production credentials, and environment-specific settings before deployment.

**Reason:** Production environments require secure and reliable database configuration.

## 3. Strengthen End-to-End Test Isolation

The current end-to-end tests clean up test governorate data before and after execution.

**Future improvement:** Consider using a dedicated test database or transaction-based isolation for more complex test scenarios.

**Reason:** Better isolation reduces the risk of test data affecting other tests or development data.

## 4. Expand API Test Coverage

The existing tests cover selected service logic, mapping, validation, and API behavior.

**Future improvement:** Add more tests for edge cases, invalid identifiers, duplicate records, and additional authorization scenarios.

**Reason:** Broader coverage improves reliability as the API grows.

## 5. Review Database Constraints and Indexes

**Future improvement:** Review foreign-key constraints, unique constraints, and indexes as the data model and query patterns evolve.

**Reason:** Appropriate constraints protect data integrity, while indexes can improve query performance when needed.
