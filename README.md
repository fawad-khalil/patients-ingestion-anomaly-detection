# Vitarc

Health data ingestion service — NestJS + TypeORM + PostgreSQL.

> Skeleton README. Expanded in a later commit.

## Requirements

- Node 20 LTS
- Docker (for local PostgreSQL)

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env

# 3. Start PostgreSQL
docker compose up -d

# 4. Run the app (watch mode)
npm run start:dev
```

The app listens on `http://localhost:3000`.

## Health check

```bash
curl localhost:3000/health
# -> {"status":"ok"}
```

## Database migrations

Migrations are explicit and reviewable (`migrationsRun` is disabled;
`synchronize` is always `false`).

```bash
npm run migration:generate -- src/migrations/<Name>
npm run migration:run
npm run migration:revert
```

## Exercise the API

`npm run seed` and `npm run demo` both reset the DB and re-ingest all seven
sample sources for the demo patient (`VTR-00471`) — safe to run standalone or
back-to-back in either order.

```bash
npm run seed   # reset + ingest, minimal confirmation output
npm run demo   # reset + ingest, then prints the full snapshot + ranked watchList
```

Or query the running app directly (after `npm run start:dev` and a seed/demo run):

```bash
curl localhost:3000/patients/VTR-00471/snapshot | jq
```

## Tests

```bash
npm test          # unit tests
npm run test:e2e  # end-to-end tests
npm run test:cov  # coverage
```
