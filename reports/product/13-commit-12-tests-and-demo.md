# Commit 12 — Tests & demo script

**Goal:** Solidify the test suite and provide a one-command demo that ingests all
seven sources and prints the snapshot + anomalies — the primary way a reviewer
exercises the service.

**Why now / dependencies:** Commits 01–11 (system complete). Consolidation.

**Scope (files/dirs touched):**
- `scripts/demo.ts` — ingest all seven files → print snapshot JSON + watchList
- `scripts/seed.ts` — reset DB + ingest (idempotent)
- `test/e2e/full-pipeline.e2e-spec.ts` — ingest-all → assert snapshot + anomalies
- `test/unit/*` — fill gaps (normalizers, dedup, each adapter, trend)
- `package.json` — `demo`, `seed` scripts
- `README.md` — "how to exercise the API" section (curl + demo)

**Key decisions & assumptions:**
- **Demo script is the headline deliverable UX** (brief accepts "a CLI
  demonstration, a test script, or a Postman collection"). One command, real data,
  readable output → reviewer sees the whole system in 30 seconds.
- **Idempotent seed** relies on `dedupeKey` upserts (commit 03) so re-runs are safe.
- **Test pyramid**: many fast unit tests on the messy-data logic (the risky part),
  a few e2e tests on the API contract. Coverage target ~85% (repo norm), with
  normalization/dedup/adherence math always covered.
- e2e uses the same Postgres via a test schema/database; migrations run in setup.

**Verification:**
- `npm test` → all unit + e2e green; coverage report meets target on
  ingestion/anomaly modules.
- `npm run demo` → ingests seven files, prints snapshot with the ranked acute
  watch item; exits 0.
- Fresh clone + `docker compose up` + `npm run seed` + `npm run demo` works end-to-end.

**Commit message:**
`test: add full-pipeline e2e, unit coverage, and demo/seed scripts`
