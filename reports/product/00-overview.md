# 00 — Overview & Roadmap

## What we're building

A backend service (NestJS + TypeScript, PostgreSQL via TypeORM) that:

1. **Ingests** seven heterogeneous data sources for one patient (Sara Shalabi)
   into a **unified patient timeline**.
2. Exposes a **health snapshot API** answering: latest vitals (with when/how
   captured), 48h medication adherence, reported symptoms, key clinical
   findings, and "what the care team should watch."
3. Performs **anomaly detection** — threshold breaches, missed/delayed meds,
   directional trends, and clinically significant document findings — surfaced
   through the snapshot.

Out of scope (per the brief): UI, auth, deployment, LLM integration, perf tuning.

## The seven sources

| # | File | Format | Ingested by commit |
|---|------|--------|--------------------|
| 1 | `data/patient_profile.json` | JSON (reference doc) | 04 |
| 2 | `data/manual_entries.json` | JSON (self-reported) | 05 |
| 3 | `data/wearable_export.xml` | Apple Health XML | 06 |
| 4 | `data/lab_cbc_kauh.pdf` | PDF table, bilingual | 07 |
| 5 | `data/renal_ultrasound_sgh.pdf` | PDF narrative + measurements | 08 |
| 6 | `data/echocardiogram_fakeeh.pdf` | PDF table + narrative | 08 |
| 7 | `data/PHOTO-2026-05-25-18-43-01.jpg` | **Image** of chest X-ray report | 09 |

> The brief lists `chest_xray_kauh.pdf`; the actual artifact is a **JPG photo**
> of the KAUH chest X-ray report. We treat it as an image-ingestion concern.

## Architecture (one-liner per layer)

```
        ┌─────────────────────────────────────────────────────────┐
raw ──▶ │  SourceAdapter (per format)                             │
files   │    parse → map to canonical records                     │
        ├─────────────────────────────────────────────────────────┤
        │  Normalization pipeline                                  │
        │    units → SI/clinical std · timestamps → UTC ·         │
        │    dedup (natural key) · provenance capture             │
        ├─────────────────────────────────────────────────────────┤
        │  Unified timeline (Postgres/TypeORM)                    │
        │    Patient · Observation · ClinicalDocument · ...       │
        ├───────────────────────────┬─────────────────────────────┤
        │  SnapshotService          │  AnomalyService             │
        └───────────────────────────┴─────────────────────────────┘
                        │
                REST controllers  (GET /patients/:id/snapshot)
```

**Extensibility contract:** a new hospital or device = a new `SourceAdapter`
implementation + (for PDFs) a new layout parser registered by hospital. Nothing
downstream of normalization changes.

## Commit map

| Commit | Title | Responsibility |
|--------|-------|----------------|
| 01 | Scaffolding & tooling | infra |
| 02 | Unified data model | data modeling |
| 03 | Ingestion framework & normalizers | ingestion |
| 04 | Profile ingestion | ingestion |
| 05 | Manual-entries ingestion | ingestion |
| 06 | Wearable (Apple Health XML) ingestion | ingestion |
| 07 | PDF framework + CBC lab | ingestion |
| 08 | PDF renal + echo | ingestion |
| 09 | Chest X-ray image | ingestion |
| 10 | Health snapshot API | snapshot |
| 11 | Anomaly detection | anomaly |
| 12 | Tests & demo script | quality |
| 13 | Write-up & scale note | deliverables |

## How this maps to the evaluation criteria

- **Data modeling & schema** → commit 02: a single canonical `Observation`
  shape (typed value + unit + UTC time + source provenance) plus a
  cross-facility patient identity map. New sources plug into the same model.
- **Handling messy data** → commits 03–09, driven by `01-messy-data-catalog.md`:
  unit conversions, timezone reconciliation, dedup, out-of-order tolerance,
  empty-value handling, multi-device attribution.
- **Judgment under ambiguity** → every commit doc has an explicit
  "Key decisions & assumptions" section; the write-up (13) consolidates them.
- **Clinical awareness** → conservative behavior on uncertainty (never coerce
  empty→0), reference ranges on labs, source+time on every reading, and the
  cross-source correlation in anomaly detection (11).
- **Prioritization** → the commit order front-loads the model and ingestion
  spine; anomaly severity ranking (11) is explicit; deferrals (OCR, ML) are
  named in commits 09 and 13.

## How to read these docs

`01-messy-data-catalog.md` is the shared reference. Each `NN-commit-*` doc is
self-contained and follows the same six-section template (goal, dependencies,
scope, decisions, verification, commit message).
