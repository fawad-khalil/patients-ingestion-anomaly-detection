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
docs/          the take-home brief (Vitarc_Take_Home_Exercise.docx)
```

The full per-commit design record (including the messy-data catalog) is in
[`reports/product/`](reports/product/).

## Architecture & key decisions

### Key architectural decisions & why

**Canonical `Observation` table + `SourceAdapter` registry as the extensibility
seam.** Every quantitative reading — wearable, self-reported, or lab — lands in
one `Observation` shape: `kind`, `valueNumeric`/`valueSecondary`, `unit`,
`effectiveTime` (UTC), `source`, `captureMethod`, `raw` (JSONB), `dedupeKey`. A
`SourceAdapter` interface (`parse(input): CanonicalRecord[]`) plus a registry
(`src/ingestion/ingestion.module.ts`) is the only thing a new hospital or device
needs to implement. Nothing downstream — normalization, snapshot, anomaly
detection — changes when a new source is added. This is the single decision
that makes the "handle messy, heterogeneous data" requirement tractable: the
mess is absorbed at the adapter boundary, not smeared across the model.

**Provenance-mandatory schema.** `source`, `captureMethod`, and `effectiveTime`
are non-nullable on every `Observation`. A vitals reading with no attribution
of who/what captured it and when isn't clinically usable — the snapshot's
"latest vitals" answer is only trustworthy because every row can answer
"how do we know this."

**Parser-per-layout for documents.** PDFs and the chest X-ray image go through
a parser registry keyed by hospital + report type, detected from header text
(`src/ingestion/pdf/parser-registry.ts`). Adding a hospital means adding a
parser; the generic `PdfAdapter`/`ImageReportAdapter` and everything downstream
is untouched. This is deliberately not a single "smart" template — the three
real layouts (KAUH CBC table, SGH renal narrative, Fakeeh echo table+narrative)
don't share enough structure to make one parser safe.

**Correlation-first anomaly ranking.** Detectors (threshold, adherence, trend,
document-finding) run independently and are additive — adding one doesn't
touch the others. But the engine's real job is correlation: co-occurring
signals (rising BP + dizziness + chest tightness + a delayed antihypertensive
dose, all on one afternoon) are grouped into a single top-priority watch item
rather than surfaced as three or four separate medium alerts. This mirrors how
a clinician actually reads a chart and avoids alert fatigue.

### Tradeoffs considered

- **Single `Observation` table vs. per-metric tables** — chosen for uniform
  snapshot/anomaly queries and a single extensibility point; the cost is a
  wider, `kind`-discriminated schema instead of narrow typed tables. Accepted:
  query uniformity outweighs the loss of per-metric column typing.
- **Global vs. patient-specific thresholds** — thresholds default to
  population values (safe, immediately usable for any new patient) but are
  overridable per patient. The trend detector is the one place a patient's own
  baseline (her resting HR) already matters, as a light step toward
  personalization without requiring a history of "normal" before the system is
  useful.
- **Postgres vs. a lighter store** — Postgres was chosen from commit 01 for
  JSONB (`raw`, `qualityFlags`), migration discipline (`synchronize: false`),
  and because it's the substrate the scale note assumes throughout.
- **Streaming vs. DOM XML parsing** for the Apple Health export — the sample
  file is small enough that whole-document parsing is the pragmatic choice
  today; `sax` is already a dependency for the day the export stops fitting in
  memory (see [Scale](#scale--1--10000-patients) below).

### What we chose not to build & why

- **OCR for the chest X-ray photo.** The seventh source is a photographed
  report (glare, skew, gradient background), not a clean PDF — OCR on it is
  its own reliability project, not a weekend add-on. We instead committed a
  manual transcription and ran it through the same text parser used for PDFs,
  with `raw.extraction = "manual_transcription"` recorded so nothing downstream
  mistakes it for automated extraction. Swapping in `tesseract.js` behind the
  existing `ImageReportAdapter` interface later changes nothing else.
- **Arabic-primary lab parsing.** The KAUH CBC report is bilingual; we parse
  the English analyte column and tolerate/ignore the Arabic column. This is a
  named gap, not a silent one — onboarding a hospital whose primary report
  language is Arabic would require a real parser, not a header tweak.
- **Auth, UI, deployment, ML-based anomaly detection.** Explicitly out of scope
  per the brief. The anomaly engine is deterministic rules over clinical
  thresholds and trends, not a trained model — see the LLM section below for
  where a model *would* fit.
- **The T1 timezone ambiguity is flagged, not fixed.** Several manual entries
  end in `Z` (UTC) but are labeled against what reads as Riyadh local time
  (e.g., `morning_fasting` at `07:45Z` looks like 10:45 Riyadh, not a genuine
  07:45 UTC reading). We do not guess and silently shift it: doing so would be
  fabricating a correction with no confirmed source of truth for which
  timestamp is "real." Instead we store the value as-declared, set
  `qualityFlags.tzAmbiguous`, and surface it — a clinician or the reporting
  patient can resolve it with context the ingestion layer doesn't have. In a
  clinical system, an honest "we're not sure" beats a confident guess.

### Implementation decisions & assumptions

- **Medication-adherence tolerance is a fixed 30 minutes.** A dose is `delayed`
  rather than `taken` once it is more than 30 minutes off its scheduled time.
  Some medications are far less forgiving of timing than others, so 30 minutes is
  a deliberate middle-ground default for a POC. The better long-term answer is a
  tolerance that can be customised per patient and/or per prescribed item in the
  Rx — a more advanced feature to plan against real industry need.
- **`clinicalFindings` surfaces only flagged/actionable findings** — abnormal
  impressions plus out-of-range measurements — not every finding extracted from
  the documents. This saves time for the POC; the pipeline already captures the
  rest (normal labs, benign impressions), so a later revision can include them
  all and add a filter here to reduce noise on the frontend when a user wants it.
- **Adherence reports a `missed` array even though the brief's example JSON shows
  only a `delayed` array per medication.** Classifying doses as taken/delayed/
  missed but omitting the missed set would hide the most important adherence
  failure, so we surface `missed` explicitly for full traceability and to avoid a
  silent gap. The exact shape can be revised once real data is available.
- **The BP threshold's `critical` tier is `≥ 160/100`.** A standalone BP reading
  at/above this reads `critical` before correlation absorbs it, but since it gets
  folded into the correlated acute-hypertensive item anyway, this mainly affects
  the severity label attached as evidence, not the final ranking.
- **Resting-HR rise is evidence within the correlated item, not its own line
  item.** This matches the brief's parenthetical treatment of "rising wearable
  resting HR + manual BP" as one combined signal. No separate HR line item keeps
  the watch-list fewer and cleaner, consistent with correlation over count.

### Clinical-awareness callouts

- **Never coerce empty → 0.** A dropped SpO₂ reading (empty string in the raw
  export) is dropped with a logged warning, never treated as 0% — a 0% SpO₂
  reading would be a false cardiac-arrest-level alarm.
- **Reference ranges come from each report, not a hard-coded table.** Flagging
  a lab value out-of-range uses the range printed on that specific report,
  because ranges are lab- and assay-specific.
- **NSAID allergy + asthma is a standing safety constraint**, attached wherever
  an anti-inflammatory might otherwise be suggested — not a one-off check.
- **Borderline SpO₂ (94%) is ranked `moderate`, not `critical`,** in the
  context of a known asthma history — conservative severity that neither
  over-alarms nor dismisses a real watch-worthy signal.

### LLM / agent integration

Two distinct roles, both bounded by existing interfaces rather than replacing
them. **(a) Extraction:** an LLM can act as a structured-output extractor for
PDFs and images, sitting *behind* the existing `SourceAdapter`/parser-registry
contract — the same contract a new hospital's hand-written parser fulfills
today. Its output would be validated against the canonical `Observation`/
`DocumentFinding` schema, and low-confidence extractions would route to a
human-in-the-loop review queue rather than auto-committing to the timeline —
this is a direct successor to the manual-transcription seam used for the chest
X-ray (commit 09). **(b) Reasoning:** a reasoning agent over the unified
timeline could generate narrative summaries and explain cross-source
correlations in prose, but it would sit downstream of, and be constrained by,
the deterministic anomaly engine — the engine decides severity and ranking,
the model explains and narrates. We would not let a model freely re-rank or
invent anomalies: a clinical system needs the same input to always produce the
same watch-list, and that determinism and traceability is worth more than a
model's judgment at the decision layer. LLM as narrator, rules as the
guardrail.

## Product & business decisions and compromises

The architecture choices above were made in service of what Vitarc actually
sells: a chronic-disease companion that turns fragmented data — three hospitals,
a wearable, and the patient's own entries — into something a patient and their
care team can *act on*. The decisions below are the same engineering choices
re-read from a product and business lens.

- **One patient across many systems is the product, not the plumbing.** The
  cross-facility identity map (three MRNs — KAUH, SGH, SFH — reconciled to one
  internal `VTR-00471`) is the feature that lets a care team see a single
  longitudinal record instead of logging into three portals. We deliberately
  modeled identity as its own concern rather than naive-joining on MRN, because
  the "one view of the patient" promise breaks the first time two hospitals
  reuse or collide on an identifier.
- **Trust beats completeness.** In a companion a care team relies on, one wrong
  number or one false alarm erodes adoption faster than a missing reading. That
  is why we drop/flag ambiguous data (empty SpO₂, the `Z`-vs-Riyadh timestamps)
  instead of imputing it, and why every reading carries its source and capture
  time. The business cost is fewer data points and visible "we're not sure"
  flags; the payoff is a record clinicians can defend.
- **Actionability is the deliverable, not a data lake.** Correlation-first
  ranking exists because the product's job is answering "what should the care
  team pay attention to *right now*," not dumping every reading. Collapsing
  rising BP + dizziness + chest tightness + a delayed antihypertensive into one
  prioritized watch item directly fights alert fatigue — the single most common
  reason clinical alerting tools get muted and then abandoned (i.e. churn).
- **Cost-to-onboard is a go-to-market lever.** Each new hospital or device is a
  unit of growth, so onboarding is engineered to be "write one adapter/parser"
  rather than a bespoke integration project. That keeps integration cost linear
  and quotable to a prospective hospital partner, instead of every new data
  source reopening the core pipeline.
- **Useful on day one, personalized later.** Global clinical thresholds mean a
  brand-new patient gets value immediately with no baseline history, while the
  per-patient override hook (and baseline-relative trend detection) leaves a
  clear path to personalization. The compromise is that population thresholds
  over- and under-alarm at the margins until a patient is individually tuned.
- **Determinism at the decision layer is a trust/governance asset.** Keeping the
  anomaly engine deterministic — LLM as narrator, rules as guardrail — means the
  same input always yields the same watch-list. That reproducibility and
  traceability is what makes a clinical-adjacent product auditable and far easier
  to get through clinical governance than a model that silently re-ranks risk.

### Compromises made (and why they were the right call for a 5-hour budget)

> ⚠️ **Biggest compromise — no authentication or access control.** Every
> endpoint, including `GET /patients/:id/snapshot`, is currently open: anyone who
> can reach the service can read any patient's complete record. The system stores
> and serves PHI with **no protection today**. This was an accepted POC tradeoff —
> auth is explicitly out of scope in the brief, and the 5-hour budget went to the
> ingestion and reasoning core — but it is not a detail that can ship. Authentication,
> authorization with per-patient/per-tenant isolation, transport encryption, and
> audit logging are the hard gate that **must be closed before this touches real
> patient data or goes live.**


- **Chest X-ray transcription instead of OCR** — proved the image source flows
  end-to-end through the same model and anomaly path without sinking the budget
  into OCR reliability. Deferred behind the adapter interface, not blocked.
- **English-only lab parsing** — Arabic-primary onboarding is named as a real
  future cost rather than pretended-solved.
- **Scale is designed, not implemented** — the budget went to data modeling and
  messy-data correctness (what actually determines whether the system survives
  production input) over horizontal scale, which is a known, bounded follow-on
  (below).
- **Ingestion is manual, one-shot batch — there is no automated trigger.** New
  data is picked up only by re-running the CLI (`npm run seed` / `npm run demo`),
  which reads the fixed source files from `data/` and calls each adapter; there is
  no cron, queue, file watcher, or ingestion endpoint. This was a conscious
  time tradeoff — within the 5-hour budget the value was in getting ingestion
  *correct* (unit/timezone normalization, dedup, provenance, idempotent upserts)
  rather than in the delivery mechanism that feeds it. The design already makes
  automation a small step: because the `dedupeKey` upsert is idempotent, a queued
  worker, webhook, or scheduled poller (see [Scale](#scale--1--10000-patients))
  can call the same `.ingest()` path safely and at-least-once with no new dedup
  logic. Re-ingesting observations is safe today; a profile refresh still needs
  the `ReferenceService.replaceForPatient` idempotency fix noted in the tests.
- **No UI, deployment, or LLM integration** — out of scope per the brief.
  (Authentication is the more serious omission — see the security callout above.)

## Scale — 1 → 10,000 patients

The current system runs the whole pipeline (ingest → normalize → persist →
snapshot) synchronously, in-process, for one patient. Getting to 10k patients
is a scaling problem, not a redesign — every seam below already exists in the
current code and just needs to move from "one process, one call" to
"many workers, partitioned data."

```mermaid
flowchart TB
    T["Ingestion triggers<br/>file upload · device sync"]
    Q(["Queue<br/>one job per source file / sync event"])
    W["N stateless ingestion workers<br/>SourceAdapter + normalize (unchanged)"]

    subgraph pg["PostgreSQL — Observation / Anomaly, partitioned by patientId then time"]
        direction TB
        PRIM[("Primary<br/>writes / ingest")]
        SNAP[("Materialized snapshot<br/>1 row per patient,<br/>incrementally updated")]
        REPL[("Read replicas<br/>snapshot reads")]
        PRIM -->|"per new observation,<br/>recompute affected sections"| SNAP
        PRIM -.->|"streaming replication"| REPL
        SNAP -.->|"replicated"| REPL
    end

    T --> Q --> W
    W -->|"upsert on dedupeKey<br/>idempotent, at-least-once"| PRIM
    REPL -->|"GET /patients/:id/snapshot"| API["Snapshot API"]
```

- **Stateless ingestion workers behind a queue.** The `SourceAdapter` interface
  is already a pure function of its input file/payload — it has no shared
  in-process state. Moving from "call it directly" to "a worker pool pulls
  jobs off a queue" is additive: one job per source file/device-sync event,
  fanned out across as many workers as ingestion volume needs.
- **Patient/time-partitioned timeline.** `Observation` (and `Anomaly`) tables
  partition by `patientId` (hash or range) and secondarily by time. At 10k
  patients with dense wearable data, this keeps per-patient timeline scans and
  snapshot queries bounded instead of scanning one ever-growing table.
- **Read replicas for the snapshot path.** Snapshot reads are frequent and
  read-only; ingestion writes are bursty but comparatively rare per patient.
  Splitting reads onto replicas isolates the snapshot API's latency from
  ingestion load.
- **Materialized, incrementally-updated snapshots.** Recomputing a snapshot
  from the full timeline on every `GET` doesn't scale once each patient has
  years of dense data. Instead, a materialized snapshot row per patient is
  updated incrementally as each new observation lands (only the affected
  sections — latest vitals of that `kind`, adherence window, watch-list —
  are recomputed), and the API serves the precomputed row.
- **Idempotent, at-least-once ingestion is already built in.** The
  `dedupeKey` (kind + effectiveTime + source + device) upsert from commit 03
  is exactly what lets queued workers retry a failed or redelivered job
  without special-casing dedup in the queue layer — a job can be replayed
  safely, at any scale, with no additional logic.
- **Observability and backpressure for device bursts.** Many wearables syncing
  at once (e.g., a fleet re-syncing after an outage) needs queue-depth
  monitoring and backpressure (rate-limit or shed low-priority jobs), not just
  "add more workers" — otherwise a burst degrades snapshot latency for
  unrelated patients sharing the same database.
- **PHI hardening is the real-world layer this note doesn't build.**
  Encryption at rest and in transit, audit logging on every read/write of
  patient data, and per-tenant/per-facility isolation are out of scope for
  this exercise (per the brief) but are not optional at 10k real patients —
  they're the actual production requirement this scale note assumes gets
  built alongside the throughput work above, not after it.
