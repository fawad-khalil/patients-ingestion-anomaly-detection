# 01 — Messy-Data Catalog

The rough edges found in the actual dataset. Each ingestion commit references the
items it must handle. The guiding principle is **conservative behavior on
uncertainty**: normalize what we can prove, flag what we can't, never silently
fabricate a clinical value.

## Units

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| U1 | `data/manual_entries.json` `ME-012` | Glucose given as `glucose_mmol_l: 12.8` while all others are `glucose_mg_dl` | Convert mmol/L → mg/dL ×18.0182 (≈ 231 mg/dL). Store canonical mg/dL + keep original. |
| U2 | `data/wearable_export.xml` SpO₂ | Decimal fraction (`0.97`) | Store as % (97). Canonical unit `%`. |
| U3 | `data/wearable_export.xml` HR | Integer bpm — fine | Pass through, unit `count/min` → `bpm`. |

## Field-name / shape variance

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| F1 | `ME-015` | Uses `systolic`/`diastolic` instead of `systolic_mmhg`/`diastolic_mmhg` | Adapter aliases both spellings to canonical BP fields. |
| F2 | Manual entries | Heterogeneous `type`s (blood_pressure, blood_glucose, medication_taken, symptom, inhaler_use) share one array | Map each `type` to its observation/event kind. |

## Timestamps & timezone

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| T1 | Most manual entries | End in `Z` (UTC) yet labeled e.g. `morning_fasting` at `07:45Z` (=10:45 Riyadh) — implausible as true UTC | **Document the ambiguity.** Store as-declared UTC but record a data-quality note; do not silently shift. Discuss in write-up. |
| T2 | `ME-012` | Uses `+03:00` offset (differs from the `Z` siblings) | Parse offset correctly → UTC. |
| T3 | `data/wearable_export.xml` | Uses `+0300` (no colon) | Parse to UTC. |
| T4 | All | Snapshot/anomaly logic must compare across sources | Everything normalized to a single UTC `effectiveTime`; display can localize to Asia/Riyadh. |

## Duplicates & ordering

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| D1 | `data/wearable_export.xml` | HR at `2026-04-08 10:15:22` appears **twice** (identical value) | Dedup by natural key (type + startDate + source). |
| D2 | `data/wearable_export.xml` | Records appended **out of order** at end of file (e.g. 10:15, 09:45, 12:00 blocks, plus a late 20:30 HR) | Ingestion is order-independent; sort by `effectiveTime` at query time. |
| D3 | `data/wearable_export.xml` | One HR record's `creationDate` is `2026-04-09 20:30:06` with a device `creation date:2026-04-09` (differs from the canonical `2025-12-15` device string) | Dedup/normalize on the measurement's `startDate`, not `creationDate`; `creationDate` is metadata only. |

## Missing / empty values

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| M1 | `data/wearable_export.xml` | An SpO₂ record has `value=""` (empty) | **Drop with a logged data-quality warning.** Never coerce empty → 0 (0% SpO₂ is a false alarm). |
| M2 | `data/wearable_export.xml` | Sleep coverage and SpO₂ sampling are sparse / have gaps (device disconnects) | Represent as gaps; do not interpolate. Absence ≠ zero. |

## Multi-device / provenance

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| P1 | `data/wearable_export.xml` | A `Sara's Fitbit` (Sense 2) HR + SpO₂ record coexists with Apple Watch data | Attribute each observation to its device/source; keep both. |
| P2 | `data/wearable_export.xml` | `Sara's iPhone` step aggregate (6h bucket, 1850) overlaps Watch hourly step buckets | Attribute source; avoid double-counting steps in any rollup (prefer one source or mark bucket granularity). |

## Cross-facility identity

| ID | Where | Issue | Handling |
|----|-------|-------|----------|
| I1 | Across records | Three MRNs for one patient: KAUH `2016-044891`, SGH `SGH-2019-077234`, SFH `SFH-2005-031442`; internal id `VTR-00471` | Maintain a patient **identity map** (facility → MRN). Do not naive-join on MRN. |
| I2 | PDFs vs profile | Name/DOB (`Sara Ahmed Shalabi`, `1971-03-14`) consistent across docs | Use DOB + name as a soft corroboration signal for the identity map. |

## Clinically significant signals (feed snapshot + anomaly)

| ID | Signal | Source | Note |
|----|--------|--------|------|
| C1 | BP trending **up** over 48h → `171/101` with **dizziness** (sev 6) + **chest tightness** (sev 4) + salbutamol use | manual_entries | Correlated red flag; highest-priority anomaly. |
| C2 | Fasting glucose persistently high (168, 182; post-meal 195, ~231) | manual_entries | Diabetes not at target. |
| C3 | Resting HR baseline rising across 04-09 (60s → 90s–100s) | wearable | Directional trend. |
| C4 | HRV (SDNN) declining `72 → 75 → 55 → 32 → 28 → 25 ms` | wearable | Physiological stress trend. |
| C5 | SpO₂ dips to `0.94` intermittently (asthma history) | wearable | Watch near lower bound; contextualize, don't over-alarm. |
| C6 | Hb `11.8`↓, HCT `35.2`↓, MCH `28.8`↓ | CBC PDF | Mild anemia. |
| C7 | eGFR `62`, creatinine `1.1`, ACR `47.4`, RI `0.72/0.74` | renal US PDF | Early diabetic nephropathy. |
| C8 | LVH + Grade I diastolic dysfunction, EF 58% | echo PDF | Hypertensive heart disease. |
| C9 | Cardiomegaly (CTR 0.54, up from 0.52), peribronchial thickening | chest X-ray image | Progression vs prior. |
| C10 | **NSAID allergy (severe, bronchospasm) + asthma** | profile | Safety constraint for any care recommendation. |

## Data-quality policy (applied everywhere)

1. **Attribute** every stored reading with source + capture method + UTC time.
2. **Normalize** units and time to canonical forms; **retain** the raw original.
3. **Flag, don't fix** ambiguous data (T1); **drop with a warning** unusable data (M1).
4. **Never interpolate** missing clinical values; gaps are first-class.
