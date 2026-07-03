# Commit 05 — Manual-entries ingestion (`data/manual_entries.json`)

**Goal:** Ingest the patient's 18 self-reported entries (BP, glucose, meds taken,
symptoms, inhaler) into observations/medication-events, handling the field, unit,
and timezone quirks.

**Why now / dependencies:** Commit 04 (needs patient + schedule to attach doses).

**Scope (files/dirs touched):**
- `src/ingestion/adapters/manual-entries.adapter.ts`
- `src/timeline/symptom.entity.ts` (or symptom as an `Observation.kind` — see decisions)
- `test/unit/manual-entries.adapter.spec.ts`

**Type → target mapping:**
| `type` | Target | Notes |
|--------|--------|-------|
| `blood_pressure` | `Observation(blood_pressure)` systolic+diastolic, mmHg | alias `systolic`/`systolic_mmhg` (F1) |
| `blood_glucose` | `Observation(blood_glucose)` mg/dL | convert mmol/L (U1) |
| `medication_taken` | `MedicationEvent` per med, matched to schedule | for adherence |
| `symptom` | symptom event (kind, severity, notes) | headache, dizziness, chest_tightness |
| `inhaler_use` | `MedicationEvent(Salbutamol, PRN, puffs)` | PRN, not adherence |

**Key decisions & assumptions:**
- **Unit conversion U1**: `ME-012` `12.8 mmol/L` → ~231 mg/dL canonical; original
  retained in `raw`.
- **Field aliases F1**: adapter resolves both `systolic`/`diastolic` and the
  `*_mmhg` variants.
- **Timezone T1/T2**: parse offsets exactly. For the suspicious `Z`-labeled
  entries, store the declared UTC but set `qualityFlags.tzAmbiguous = true` and
  log it — we flag, we don't silently shift. (Rationale documented in write-up.)
- **Symptoms** carry `severity` (patient 0–10 scale) and free-text `notes`;
  `ME-015` note "Should I go to ER?" and dizziness/chest-tightness are the
  human signal the anomaly engine later correlates (C1).
- **Medication events matched to schedule** by name+dose; unmatched (e.g. the
  bedtime paracetamol mentioned only in a note) are not invented — notes stay in `raw`.

**Verification:**
- Ingest → 18 entries produce: 5 BP observations, 4 glucose (one converted),
  medication events for the taken doses, 3 symptom events, 1 inhaler event.
- Spec asserts `ME-012` glucose ≈ 231 mg/dL and `ME-015` BP = 171/101 via alias.
- `IngestionReport` lists the `tzAmbiguous` flags.

**Commit message:**
`feat(ingestion): ingest manual entries with unit, alias, and tz handling`
