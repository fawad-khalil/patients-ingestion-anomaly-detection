# Commit 02 — Unified data model

**Goal:** Define the canonical schema that represents all heterogeneous medical
data coherently, with one migration.

**Why now / dependencies:** Commit 01. The model is the contract every adapter
targets, so it comes before ingestion.

**Scope (files/dirs touched):**
- `src/patients/entities/patient.entity.ts`
- `src/patients/entities/patient-identifier.entity.ts` (facility → MRN identity map)
- `src/timeline/entities/observation.entity.ts` (the core timeline row)
- `src/timeline/entities/clinical-document.entity.ts`
- `src/timeline/entities/document-finding.entity.ts` (structured findings + measurements from docs)
- `src/reference/entities/condition.entity.ts`
- `src/reference/entities/medication-schedule.entity.ts`
- `src/reference/entities/medication-event.entity.ts` (dose taken / inhaler use)
- `src/reference/entities/allergy.entity.ts`
- `src/reference/entities/care-team-member.entity.ts`
- `src/anomalies/entities/anomaly.entity.ts`
- `src/database/migrations/<ts>-InitialSchema.ts`

**Canonical `Observation` shape (the heart of the model):**
| Field | Purpose |
|-------|---------|
| `id` | PK |
| `patientId` | FK |
| `kind` | enum: `heart_rate`, `spo2`, `blood_pressure`, `blood_glucose`, `hrv`, `steps`, `sleep`, `respiratory`, ... |
| `valueNumeric` / `valueSecondary` | normalized value(s) — e.g. BP systolic/diastolic |
| `unit` | canonical unit (bpm, %, mg/dL, mmHg, ms, count) |
| `effectiveTime` | **UTC** instant the reading applies to |
| `source` | enum: `apple_health`, `fitbit`, `iphone`, `manual`, `<facility>` |
| `sourceDevice` | free text (e.g. "Apple Watch Series 7") |
| `captureMethod` | `wearable`, `self_reported`, `lab`, `imaging` |
| `raw` | JSONB — original payload for audit/repro |
| `dedupeKey` | unique natural key (see commit 03) |
| `qualityFlags` | JSONB — e.g. `{"tzAmbiguous": true}` |

**Key decisions & assumptions:**
- **One `Observation` table for all quantitative timeline data**, discriminated by
  `kind` — makes "where does a new source plug in" obvious and keeps
  snapshot/anomaly queries uniform. (Documents/findings are separate because they
  are qualitative + multi-valued.)
- **Provenance is mandatory** (`source`, `captureMethod`, `effectiveTime`) — a
  reading with no attribution is not clinically trustworthy.
- **Identity map** (`patient_identifier`) rather than trusting a single MRN
  (catalog I1). Internal `VTR-00471` is the anchor.
- **Blood pressure** modeled as a single observation with two numerics
  (systolic/diastolic) rather than two rows — they are one clinical reading.
- JSONB `raw` retained on every row → reproducibility and debugging.
- `synchronize:false`; schema changes only via migrations (repo migrate skill norms).

**Verification:**
- `npm run migration:run` applies `InitialSchema` cleanly.
- Inspect DB: all tables + indexes (incl. unique `dedupeKey`) present.
- A throwaway seed inserts one `Patient` + one `Observation` and reads it back.

**Commit message:**
`feat(model): add unified patient timeline schema and initial migration`
