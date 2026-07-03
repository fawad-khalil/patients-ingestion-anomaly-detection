# Commit 01 — Scaffolding & tooling

**Goal:** Stand up a bootable NestJS + TypeScript service wired to local
PostgreSQL via TypeORM, with a health endpoint, test runner, and README skeleton.

**Why now / dependencies:** Everything else builds on this. No dependencies.

**Scope (files/dirs touched):**
- `package.json`, `tsconfig.json`, `nest-cli.json`, `.eslintrc`, `.prettierrc`
- `src/main.ts`, `src/app.module.ts`
- `src/config/` — env config module (`DATABASE_URL`, etc.), `data-source.ts` for TypeORM CLI/migrations
- `src/health/health.controller.ts` — `GET /health`
- `docker-compose.yml` — `postgres:16` service + volume
- `.env.example`, `.gitignore`
- `test/` — Jest + `supertest` setup, `jest-e2e.json`
- `README.md` — skeleton (run steps, to be expanded in commit 13)

**Key decisions & assumptions:**
- **NestJS** for structure (modules/providers make the adapter registry and
  services clean) — aligns with repo tooling.
- **PostgreSQL local via Docker Compose**; app reads `DATABASE_URL`. Honors
  "local is fine, no deployment."
- TypeORM `migrationsRun` disabled in favor of an explicit `migration:run`
  script (safe, reviewable migrations). `synchronize: false` always.
- Jest for unit + e2e (matches repo's test skill / 85% coverage target as a north star).
- Node 20 LTS.

**Verification:**
- `docker compose up -d` → Postgres reachable on 5432.
- `npm install && npm run start:dev` → app boots with no errors.
- `curl localhost:3000/health` → `200 {"status":"ok"}`.
- `npm test` → runs (zero tests OK at this point) and exits clean.

**Commit message:**
`chore: scaffold NestJS service with TypeORM, Postgres, and health endpoint`
