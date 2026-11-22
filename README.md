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
