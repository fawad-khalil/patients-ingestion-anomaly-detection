# Commit 13 — Write-up, scale note & README

**Goal:** Produce the non-code deliverables: the ≤2-page architecture write-up,
the 1→10k-patient scale note, the LLM-integration paragraph, and the finished
README.

**Why now / dependencies:** Everything (reflects the built system). Final commit.

**Scope (files/dirs touched):**
- `docs/WRITEUP.md` — ≤2 pages
- `docs/SCALE.md` — scale note (paragraph + diagram)
- `README.md` — finalize (run locally, exercise the API, project layout)

**Write-up must cover (per the brief):**
- **Key architectural decisions & why**: canonical `Observation` model + adapter
  registry as the extensibility seam; provenance-mandatory schema; parser-per-
  layout for documents; correlation-first anomaly ranking.
- **Tradeoffs considered**: single Observation table vs per-metric tables;
  global vs patient-specific thresholds; Postgres vs lighter store; streaming vs
  DOM XML parse.
- **What we chose not to build & why**: OCR for the chest X-ray image
  (transcription instead — commit 09); Arabic-primary lab parsing; auth/UI/deploy
  (out of scope); ML-based anomaly detection. The timezone ambiguity (T1) is
  flagged, not "fixed" — with the reasoning.
- **Clinical-awareness callouts**: never coerce empty→0 (M1); reference ranges
  from the report not hard-coded; NSAID/asthma safety constraint; conservative
  severity on borderline SpO₂.
- **LLM-integration paragraph**: where an LLM/agent fits — (a) PDF/image
  extraction as a structured-output extractor behind the existing adapter
  interface with schema validation + human-in-the-loop for low confidence;
  (b) a reasoning agent over the unified timeline for narrative summaries and
  cross-source correlation, constrained by the deterministic anomaly engine as
  guardrails (LLM explains, rules decide). Emphasize determinism/traceability for
  a clinical system.

**Scale note must cover (1 → 10k patients):**
- Stateless ingestion workers behind a queue; per-patient partitioning/sharding;
  timeline table partitioned by patient + time; read replicas for snapshot;
  precomputed/materialized snapshots with incremental updates on ingest;
  idempotent, at-least-once ingestion (the `dedupeKey` already supports this);
  observability + backpressure for device bursts; PHI concerns (encryption,
  audit, tenancy) noted as the real-world hardening layer.

**Key decisions & assumptions:**
- Write-up stays ≤2 pages — prioritize the decisions the evaluators named.
- README leads with the 3-command quickstart (`docker compose up`, `seed`, `demo`).
- **Do not squash history** — the 13 commits are the narrative (brief evaluates it).

**Verification:**
- `docs/WRITEUP.md` ≤ 2 pages and covers all four required themes.
- `docs/SCALE.md` present with the diagram/paragraph.
- README quickstart followed on a clean machine reproduces the demo.

**Commit message:**
`docs: add architecture write-up, scale note, and finalized README`
