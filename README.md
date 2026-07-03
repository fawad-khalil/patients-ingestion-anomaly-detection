# Vitarc

Health data ingestion service — ingests seven heterogeneous patient data
sources (profile, manual entries, wearable export, three hospital PDFs, and a
chest X-ray photo) into a unified timeline, and exposes a health snapshot API
with threshold/trend/adherence/document anomaly detection. NestJS + TypeORM +
PostgreSQL.

## Quickstart

```bash
npm install
docker compose up -d
npm run seed && npm run demo
```

That's it — `seed`/`demo` apply pending migrations automatically, then ingest
all seven sample sources for the demo patient (`VTR-00471`) and print the
health snapshot with the ranked anomaly `watchList`.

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
`synchronize` is always `false`). `npm run seed`/`npm run demo` apply pending
migrations for you; use these directly for manual control:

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
npm run seed   # migrate + reset + ingest, minimal confirmation output
npm run demo   # migrate + reset + ingest, then prints the full snapshot + ranked watchList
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

## Project layout

```
src/
  patients/    patient entity + facility→MRN identity map
  timeline/    Observation, ClinicalDocument, DocumentFinding entities
  reference/   conditions, medication schedules/events, allergies, care team
  ingestion/   SourceAdapter interface, adapter registry, normalizers,
               pdf/ (parser registry + per-layout parsers), adapters/
  snapshot/    GET /patients/:id/snapshot — vitals, adherence, findings
  anomalies/   threshold/trend/adherence/document detectors + correlation
  database/    migrations (synchronize: false — schema changes are explicit)
  config/      TypeORM data source config
  health/      liveness endpoint
scripts/       seed.ts, demo.ts — the primary way to exercise the system
data/          the seven sample sources + transcriptions/ (chest X-ray text)
docs/          write-up, scale note, and the take-home brief
```

See [`docs/WRITEUP.md`](docs/WRITEUP.md) for the architecture write-up and
[`docs/SCALE.md`](docs/SCALE.md) for the 1→10k-patient scale note. The full
per-commit design record (including the messy-data catalog) is in
[`reports/product/`](reports/product/).
