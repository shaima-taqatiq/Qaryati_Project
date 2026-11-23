# Entity Relationship Diagram (ERD)

## Overview

The Qaryati database is designed to store structured information about Palestinian villages, including administrative identity, alternative names, name origins, geographic information, population records, historical events, cultural heritage, economic activities, and community facilities.

The schema also supports data provenance, user roles, verification workflows, and audit logging.

## Diagram

The following Mermaid ER diagram preserves the original team logical design. This formatting repair changes no entity, attribute, relationship or cardinality. The later local auth_session extension and its approval boundaries are documented separately in [Access Session Management](access-session-management.md); it is not added to this original diagram.

```mermaid

erDiagram

    GOVERNORATE ||--o{ LOCAL_AUTHORITY : "has"

    GOVERNORATE ||--o{ VILLAGE : "contains"

    LOCAL_AUTHORITY |o--o{ VILLAGE : "administers"

    VILLAGE ||--o{ VILLAGE_NAME : "has"

    VILLAGE ||--o{ NAME_ORIGIN : "has"

    VILLAGE ||--o| VILLAGE_LOCATION : "located at"

    VILLAGE ||--o{ NEARBY_PLACE : "has nearby"

    VILLAGE |o--o{ NEARBY_PLACE : "referred to by"

    VILLAGE ||--o{ POPULATION_RECORD : "has"

    VILLAGE ||--o| HISTORICAL_OVERVIEW : "has"

    VILLAGE ||--o{ HISTORICAL_EVENT : "has"

    VILLAGE ||--o{ LANDMARK : "has"

    VILLAGE ||--o{ CULTURAL_ELEMENT : "has"

    VILLAGE ||--o{ ECONOMIC_ACTIVITY : "has"

    VILLAGE ||--o{ FACILITY : "has"

    SOURCE ||--o{ VILLAGE_NAME : "cited by"

    SOURCE ||--o{ NAME_ORIGIN : "cited by"

    SOURCE ||--o{ POPULATION_RECORD : "cited by"

    SOURCE ||--o{ HISTORICAL_OVERVIEW : "cited by"

    SOURCE ||--o{ HISTORICAL_EVENT : "cited by"

    SOURCE ||--o{ LANDMARK : "cited by"

    SOURCE ||--o{ CULTURAL_ELEMENT : "cited by"

    APP_USER |o--o{ AUDIT_LOG : "performs"

    GOVERNORATE {

        bigint id PK

        string name_ar UK

        string name_en UK

    }

    LOCAL_AUTHORITY {

        bigint id PK

        bigint governorate_id FK

        string name_ar

        string name_en

        string authority_type "MUNICIPALITY, VILLAGE_COUNCIL, JOINT_COUNCIL, OTHER"

    }

    APP_USER {

        bigint id PK

        string username UK

        string email UK

        string password_hash

        string role "ADMIN, EDITOR, VERIFIER, VIEWER"

        boolean enabled

        timestamp created_at

    }

    SOURCE {

        bigint id PK

        string title

        string source_type "BOOK, CENSUS, ARTICLE, WEBSITE, ORAL, OTHER"

        string author

        string publisher

        int publication_year

        string url

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint version

    }

    VILLAGE {

        bigint id PK

        string slug UK

        string name_ar

        string name_en

        bigint governorate_id FK

        bigint local_authority_id FK

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint version

    }

    VILLAGE_NAME {

        bigint id PK

        bigint village_id FK

        string name

        string language

        string name_type "SPELLING, TRANSLITERATION, FORMER, HISTORICAL"

        int period_from

        int period_to

        bigint source_id FK

        string data_status "PENDING, VERIFIED, DISPUTED, REJECTED"

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    NAME_ORIGIN {

        bigint id PK

        bigint village_id FK

        text meaning

        text explanation

        bigint source_id FK

        string data_status

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    VILLAGE_LOCATION {

        bigint village_id "PK, FK"

        decimal latitude

        decimal longitude

        text description

        decimal elevation_m

        decimal area_km2

        string geocode_provider

        timestamp geocoded_at

        bigint updated_by FK

        timestamp updated_at

        bigint version

    }

    NEARBY_PLACE {

        bigint id PK

        bigint village_id FK

        bigint nearby_village_id FK

        string name

        string place_type "VILLAGE, CITY"

        decimal distance_km

        string direction

        timestamp created_at

        timestamp updated_at

        bigint version

    }

    POPULATION_RECORD {

        bigint id PK

        bigint village_id FK

        int population_value "zero or more"

        int reference_year

        date reference_date

        bigint source_id FK

        text note

        string data_status "PENDING, VERIFIED, DISPUTED, REJECTED"

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint updated_by FK

        bigint reviewed_by FK

        timestamp reviewed_at

        text review_reason

        bigint version

    }

    HISTORICAL_OVERVIEW {

        bigint village_id "PK, FK"

        text overview

        bigint source_id FK

        string data_status

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    HISTORICAL_EVENT {

        bigint id PK

        bigint village_id FK

        int year_from

        int year_to

        string title

        text description

        bigint source_id FK

        string data_status

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    LANDMARK {

        bigint id PK

        bigint village_id FK

        string name

        string landmark_type "HERITAGE, ARCHAEOLOGICAL, SPRING, RELIGIOUS, VIEWPOINT, TRADITIONAL_BUILDING, OTHER"

        text description

        decimal latitude

        decimal longitude

        bigint source_id FK

        string data_status

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    CULTURAL_ELEMENT {

        bigint id PK

        bigint village_id FK

        string category "CRAFT, FOOD, AGRICULTURAL_PRACTICE, OTHER"

        string name

        text description

        bigint source_id FK

        string data_status

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint verified_by FK

        timestamp verified_at

        bigint version

    }

    ECONOMIC_ACTIVITY {

        bigint id PK

        bigint village_id FK

        string category "CROP, CRAFT, INDUSTRY, OTHER"

        string name

        text description

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint version

    }

    FACILITY {

        bigint id PK

        bigint village_id FK

        string facility_type "SCHOOL, CLINIC, LIBRARY, COMMUNITY_CENTER, PARK, SPORTS, OTHER"

        string name

        text description

        bigint created_by FK

        timestamp created_at

        timestamp updated_at

        bigint version

    }

    AUDIT_LOG {

        bigint id PK

        bigint user_id FK

        string entity_type

        bigint entity_id

        string action "CREATE, UPDATE, VERIFY, REJECT, DELETE, LOGIN_FAILED"

        jsonb old_value

        jsonb new_value

        string request_id

        timestamp created_at

    }

```

## Notes

- This diagram is the team's approved logical schema design.

- Primary keys, foreign keys, uniqueness rules, checks, indexes, and defaults are implemented or documented separately in the SQL migrations.

- The SQL migration files are the source of truth for the database constraints actually enforced by PostgreSQL.

- Changes to the approved schema should be coordinated with the team and reflected in both the ERD and the relevant migration files.

- `nearby_place` carries `version` and `updated_at` for optimistic concurrency (ADR 003). Two unique indexes prevent duplicates: `ux_nearby_place_village_nearby` (`village_id`, `nearby_village_id`, only where `nearby_village_id` is set) and `ux_nearby_place_village_name_type` (`village_id`, `lower(name)`, `place_type`). They are created by migration V4.

- `population_record` gained `updated_by` (last substantive editor), `reviewed_by`, `reviewed_at` and `review_reason` (last completed review) in migration V3; `verified_by`/`verified_at` describe the currently active approval only. Partial unique indexes: `ux_population_village_year_source` (`village_id`, `reference_year`, `source_id` where `data_status <> 'REJECTED'`) and `ux_population_one_verified_per_year` (`village_id`, `reference_year` where `data_status = 'VERIFIED'`). See ADR 005.

- `historical_event` is read through `ix_historical_event_timeline` (`village_id`, `year_from`, `year_to`, `id`), which replaced `idx_historical_event_village` in migration V6 (ADR 008, superseding ADR 006). `CHECK (year_to IS NULL OR year_from IS NULL OR year_to >= year_from)` enforces the year order; negative years represent BCE.

- `historical_overview` and `historical_event` gained a nullable `updated_by` (`app_user`, the latest substantive editor, backfilled from `audit_log`) in migration V5; it is used for the reviewer-independence check (ADR 007).

- `historical_overview`, `historical_event` and `population_record` reference `village` with `ON DELETE CASCADE`: deleting a village currently deletes its sourced history and population records without per-record audit rows. Changing this is an open team decision (P1/P3).
