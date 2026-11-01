\# Entity Relationship Diagram (ERD)



\## Overview



The Qaryati database is designed to store structured information about Palestinian villages, including administrative identity, alternative names, name origins, geographic information, population records, historical events, cultural heritage, economic activities, and community facilities.



The schema also supports data provenance, user roles, verification workflows, and audit logging.



\## Diagram



The following Mermaid ER diagram represents the team's approved database design.



```mermaid

erDiagram

&#x20;   GOVERNORATE ||--o{ LOCAL\_AUTHORITY : "has"

&#x20;   GOVERNORATE ||--o{ VILLAGE : "contains"

&#x20;   LOCAL\_AUTHORITY |o--o{ VILLAGE : "administers"



&#x20;   VILLAGE ||--o{ VILLAGE\_NAME : "has"

&#x20;   VILLAGE ||--o{ NAME\_ORIGIN : "has"

&#x20;   VILLAGE ||--o| VILLAGE\_LOCATION : "located at"

&#x20;   VILLAGE ||--o{ NEARBY\_PLACE : "has nearby"

&#x20;   VILLAGE |o--o{ NEARBY\_PLACE : "referred to by"

&#x20;   VILLAGE ||--o{ POPULATION\_RECORD : "has"

&#x20;   VILLAGE ||--o| HISTORICAL\_OVERVIEW : "has"

&#x20;   VILLAGE ||--o{ HISTORICAL\_EVENT : "has"

&#x20;   VILLAGE ||--o{ LANDMARK : "has"

&#x20;   VILLAGE ||--o{ CULTURAL\_ELEMENT : "has"

&#x20;   VILLAGE ||--o{ ECONOMIC\_ACTIVITY : "has"

&#x20;   VILLAGE ||--o{ FACILITY : "has"



&#x20;   SOURCE ||--o{ VILLAGE\_NAME : "cited by"

&#x20;   SOURCE ||--o{ NAME\_ORIGIN : "cited by"

&#x20;   SOURCE ||--o{ POPULATION\_RECORD : "cited by"

&#x20;   SOURCE ||--o{ HISTORICAL\_OVERVIEW : "cited by"

&#x20;   SOURCE ||--o{ HISTORICAL\_EVENT : "cited by"

&#x20;   SOURCE ||--o{ LANDMARK : "cited by"

&#x20;   SOURCE ||--o{ CULTURAL\_ELEMENT : "cited by"



&#x20;   APP\_USER |o--o{ AUDIT\_LOG : "performs"



&#x20;   GOVERNORATE {

&#x20;       bigint id PK

&#x20;       string name\_ar UK

&#x20;       string name\_en UK

&#x20;   }

&#x20;   LOCAL\_AUTHORITY {

&#x20;       bigint id PK

&#x20;       bigint governorate\_id FK

&#x20;       string name\_ar

&#x20;       string name\_en

&#x20;       string authority\_type "MUNICIPALITY, VILLAGE\_COUNCIL, JOINT\_COUNCIL, OTHER"

&#x20;   }

&#x20;   APP\_USER {

&#x20;       bigint id PK

&#x20;       string username UK

&#x20;       string email UK

&#x20;       string password\_hash

&#x20;       string role "ADMIN, EDITOR, VERIFIER, VIEWER"

&#x20;       boolean enabled

&#x20;       timestamp created\_at

&#x20;   }

&#x20;   SOURCE {

&#x20;       bigint id PK

&#x20;       string title

&#x20;       string source\_type "BOOK, CENSUS, ARTICLE, WEBSITE, ORAL, OTHER"

&#x20;       string author

&#x20;       string publisher

&#x20;       int publication\_year

&#x20;       string url

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   VILLAGE {

&#x20;       bigint id PK

&#x20;       string slug UK

&#x20;       string name\_ar

&#x20;       string name\_en

&#x20;       bigint governorate\_id FK

&#x20;       bigint local\_authority\_id FK

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   VILLAGE\_NAME {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       string name

&#x20;       string language

&#x20;       string name\_type "SPELLING, TRANSLITERATION, FORMER, HISTORICAL"

&#x20;       int period\_from

&#x20;       int period\_to

&#x20;       bigint source\_id FK

&#x20;       string data\_status "PENDING, VERIFIED, DISPUTED, REJECTED"

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   NAME\_ORIGIN {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       text meaning

&#x20;       text explanation

&#x20;       bigint source\_id FK

&#x20;       string data\_status

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   VILLAGE\_LOCATION {

&#x20;       bigint village\_id "PK, FK"

&#x20;       decimal latitude

&#x20;       decimal longitude

&#x20;       text description

&#x20;       decimal elevation\_m

&#x20;       decimal area\_km2

&#x20;       string geocode\_provider

&#x20;       timestamp geocoded\_at

&#x20;       bigint updated\_by FK

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   NEARBY\_PLACE {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       bigint nearby\_village\_id FK

&#x20;       string name

&#x20;       string place\_type "VILLAGE, CITY"

&#x20;       decimal distance\_km

&#x20;       string direction

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   POPULATION\_RECORD {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       int population\_value "zero or more"

&#x20;       int reference\_year

&#x20;       date reference\_date

&#x20;       bigint source\_id FK

&#x20;       text note

&#x20;       string data\_status "PENDING, VERIFIED, DISPUTED, REJECTED"

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint updated\_by FK

&#x20;       bigint reviewed\_by FK

&#x20;       timestamp reviewed\_at

&#x20;       text review\_reason

&#x20;       bigint version

&#x20;   }

&#x20;   HISTORICAL\_OVERVIEW {

&#x20;       bigint village\_id "PK, FK"

&#x20;       text overview

&#x20;       bigint source\_id FK

&#x20;       string data\_status

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   HISTORICAL\_EVENT {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       int year\_from

&#x20;       int year\_to

&#x20;       string title

&#x20;       text description

&#x20;       bigint source\_id FK

&#x20;       string data\_status

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   LANDMARK {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       string name

&#x20;       string landmark\_type "HERITAGE, ARCHAEOLOGICAL, SPRING, RELIGIOUS, VIEWPOINT, TRADITIONAL\_BUILDING, OTHER"

&#x20;       text description

&#x20;       decimal latitude

&#x20;       decimal longitude

&#x20;       bigint source\_id FK

&#x20;       string data\_status

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   CULTURAL\_ELEMENT {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       string category "CRAFT, FOOD, AGRICULTURAL\_PRACTICE, OTHER"

&#x20;       string name

&#x20;       text description

&#x20;       bigint source\_id FK

&#x20;       string data\_status

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint verified\_by FK

&#x20;       timestamp verified\_at

&#x20;       bigint version

&#x20;   }

&#x20;   ECONOMIC\_ACTIVITY {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       string category "CROP, CRAFT, INDUSTRY, OTHER"

&#x20;       string name

&#x20;       text description

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   FACILITY {

&#x20;       bigint id PK

&#x20;       bigint village\_id FK

&#x20;       string facility\_type "SCHOOL, CLINIC, LIBRARY, COMMUNITY\_CENTER, PARK, SPORTS, OTHER"

&#x20;       string name

&#x20;       text description

&#x20;       bigint created\_by FK

&#x20;       timestamp created\_at

&#x20;       timestamp updated\_at

&#x20;       bigint version

&#x20;   }

&#x20;   AUDIT\_LOG {

&#x20;       bigint id PK

&#x20;       bigint user\_id FK

&#x20;       string entity\_type

&#x20;       bigint entity\_id

&#x20;       string action "CREATE, UPDATE, VERIFY, REJECT, DELETE, LOGIN\_FAILED"

&#x20;       jsonb old\_value

&#x20;       jsonb new\_value

&#x20;       string request\_id

&#x20;       timestamp created\_at

&#x20;   }

```



\## Notes



\- This diagram is the team's approved logical schema design.

\- Primary keys, foreign keys, uniqueness rules, checks, indexes, and defaults are implemented or documented separately in the SQL migrations.

\- The SQL migration files are the source of truth for the database constraints actually enforced by PostgreSQL.

\- Changes to the approved schema should be coordinated with the team and reflected in both the ERD and the relevant migration files.

\- `nearby_place` carries `version` and `updated_at` for optimistic concurrency (ADR 003). Two unique indexes prevent duplicates: `ux_nearby_place_village_nearby` (`village_id`, `nearby_village_id`, only where `nearby_village_id` is set) and `ux_nearby_place_village_name_type` (`village_id`, `lower(name)`, `place_type`). They are created by migration V4.

- `population_record` gained `updated_by` (last substantive editor), `reviewed_by`, `reviewed_at` and `review_reason` (last completed review) in migration V3; `verified_by`/`verified_at` describe the currently active approval only. Partial unique indexes: `ux_population_village_year_source` (`village_id`, `reference_year`, `source_id` where `data_status <> 'REJECTED'`) and `ux_population_one_verified_per_year` (`village_id`, `reference_year` where `data_status = 'VERIFIED'`). See ADR 005.

- `historical_event` is read through `ix_historical_event_timeline` (`village_id`, `year_from`, `year_to`, `id`), which replaced `idx_historical_event_village` in migration V6 (ADR 008, superseding ADR 006). `CHECK (year_to IS NULL OR year_from IS NULL OR year_to >= year_from)` enforces the year order; negative years represent BCE.

- `historical_overview` and `historical_event` gained a nullable `updated_by` (`app_user`, the latest substantive editor, backfilled from `audit_log`) in migration V5; it is used for the reviewer-independence check (ADR 007).

- `historical_overview`, `historical_event` and `population_record` reference `village` with `ON DELETE CASCADE`: deleting a village currently deletes its sourced history and population records without per-record audit rows. Changing this is an open team decision (P1/P3).
