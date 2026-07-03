# Commit 03 — Ingestion framework & normalizers

**Goal:** Build the pluggable ingestion spine — a `SourceAdapter` interface, an
orchestrator, and the shared normalization/dedup utilities every source reuses.

**Why now / dependencies:** Commit 02. This is the reusable machinery; per-source
adapters (04–09) are thin on top of it.

**Scope (files/dirs touched):**
- `src/ingestion/source-adapter.interface.ts` — `parse(input): CanonicalRecord[]`
- `src/ingestion/ingestion.service.ts` — orchestrator: run adapter → normalize → dedup → persist; collect a per-run `IngestionReport` (counts, warnings, dropped).
- `src/ingestion/ingestion.module.ts` — adapter registry (DI token → adapter map).
- `src/ingestion/normalizers/units.ts` — `spo2FractionToPercent`, `mmolToMgDl` (×18.0182), BP field-alias resolver.
- `src/ingestion/normalizers/time.ts` — parse `Z`, `+03:00`, `+0300` → UTC `Date`; localize helper (Asia/Riyadh).
- `src/ingestion/normalizers/dedupe.ts` — `dedupeKey(kind, effectiveTime, source, device)`.
- `src/ingestion/ingestion.report.ts` — structured result type.
- `test/unit/normalizers.spec.ts`

**Key decisions & assumptions:**
- **Adapter pattern** is the extensibility seam: onboarding a new hospital/device
  = implement one interface + register it. Catalog references: this is what makes
  I1/P1/F1 handling local to each adapter while shared logic stays central.
- **Dedup by natural key** (catalog D1/D3): `kind + effectiveTime + source + device`.
  `creationDate` is explicitly excluded from the key.
- **Idempotent ingestion**: re-running a source upserts on `dedupeKey`, so the
  demo/tests can re-ingest safely and out-of-order files (D2) converge.
- **Normalizers are pure functions** (easy to unit-test, no DB) — the messy-data
  policy lives here and is verified in isolation.
- **Every drop/flag is recorded** in `IngestionReport` (catalog M1, T1) rather
  than swallowed — visibility over silence.

**Verification:**
- `npm test test/unit/normalizers.spec.ts` covers:
  - `0.97 → 97`; `12.8 mmol/L → ~231 mg/dL`.
  - `2026-04-08T07:45:00Z`, `...+03:00`, `...+0300` all → correct UTC.
  - BP alias: `{systolic}` and `{systolic_mmhg}` resolve identically.
  - `dedupeKey` collapses D1's duplicate; distinct for different sources.
- A fake in-test adapter round-trips two records (one duplicate) → one row persisted.

**Commit message:**
`feat(ingestion): add source-adapter framework, normalizers, and dedup`
