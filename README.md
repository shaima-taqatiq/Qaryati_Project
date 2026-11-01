# Qaryati – Palestinian Villages Knowledge Platform

Qaryati is a backend API for managing structured information about Palestinian villages, including village identity, administration, names, geography, population, history, heritage, economy, facilities, and data sources.

## Technology Stack

* NestJS
* TypeScript
* PostgreSQL
* TypeORM
* Docker

## Project Setup

### 1. Clone the repository

```bash
git clone https://github.com/shaima-taqatiq/Qaryati_Project.git
cd Qaryati_Project
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root based on `.env.example`:

```env
DB_HOST=127.0.0.1
DB_PORT=5433
DB_USERNAME=qaryati
DB_PASSWORD=qaryati
DB_DATABASE=qaryati
```

### 4. Start PostgreSQL with Docker

```bash
docker compose up -d
```

To verify that the database container is running:

```bash
docker ps
```

### 5. Run the application

Development mode:

```bash
npm run start:dev
```

The API will be available at:

```text
http://localhost:3000
```

## Stop the Database

```bash
docker compose down
```

## Tests

Run unit tests:

```bash
npm run test
```

Run end-to-end tests:

```bash
npm run test:e2e
```

Run test coverage:

```bash
npm run test:cov
```

## Project Structure

The backend follows a modular NestJS architecture. Each major domain is organized into its own module with controllers, services, DTOs, and database entities where appropriate.


## Database Documentation

- [Entity Relationship Diagram (ERD)](docs/erd.md) — documents the approved database entities, attributes, and relationships.


## API Versioning

REST endpoints use the following versioning convention:

```text
/api/v1/...
```

## Part 3 (P3): Population, Geography, History

All routes are nested under a village and need a JWT. Full details: [API reference](docs/api-reference.md) §10–12.

| Module | Main endpoints (`/api/v1/villages/{villageId}/...`) |
|---|---|
| Population | `GET`/`POST population`, `PUT population/{id}`, `PATCH population/{id}/status`, `POST population/{id}/reopen`, `DELETE population/{id}?version=n` |
| Geography | `GET`/`PUT location`; `GET`/`POST nearby-places`, `GET`/`PUT`/`DELETE nearby-places/{id}` |
| History | `GET`/`PUT history/overview`, `PATCH history/overview/status`; `GET`/`POST history/events`, `GET`/`PUT`/`DELETE history/events/{id}`, `PATCH history/events/{id}/status` |

### Integration tests

They need Docker (`docker compose up -d`) and run only against the local `qaryati_test` database (the helper refuses any other database). Run one suite at a time, by path:

```bash
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-population.json --runInBand --runTestsByPath test/population/population-workflow.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-geography.json  --runInBand --runTestsByPath test/geography/geography.int-spec.ts
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-history.json    --runInBand --runTestsByPath test/history/history.int-spec.ts
```

`test/population/population-schema.int-spec.ts` rolls migrations back and forward; run it on its own, by path, only when you change a migration.

### k6 benchmarks

`tests/performance/p3-read.js` (all P3 read endpoints) and `tests/performance/p3-timeline.js` (history timeline) run via the `grafana/k6` Docker image against a benchmark API on port 3100. That API uses `qaryati_test`, seeded with `p3-seed.sql`; `p3-cleanup.sql` removes the seeded rows afterwards. For the exact steps (seed, start the API, run k6, clean up), see [docs/performance-p3.md](docs/performance-p3.md#procedure-as-executed).

### P3 documents

- ADRs: [004 raw SQL timeline](docs/adr/004-raw-sql-historical-timeline.md), [005 population concurrency](docs/adr/005-population-concurrency-and-consistency.md), [006 defer timeline index (superseded)](docs/adr/006-defer-historical-timeline-index.md), [007 history review](docs/adr/007-history-review-workflow.md), [008 timeline index](docs/adr/008-historical-timeline-index.md)
- [Performance](docs/performance-p3.md), [test evidence](docs/test-evidence-p3.md), [open team items](docs/team-items-p3.md)

> Restart `npm run start:dev` after pulling a new migration: new `.sql` files are not copied by the watcher.

## Team Development Workflow

Each team member works on their own Git branch.

1. Create or switch to your branch.
2. Implement your changes.
3. Commit the changes.
4. Push the branch to GitHub.
5. Open a Pull Request to `main`.
6. Another team member reviews the Pull Request.
7. The Pull Request is merged into `main`.

## License

This project is developed as a university software engineering project.
