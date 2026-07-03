# Commit 04 — Profile ingestion (`data/patient_profile.json`)

**Goal:** Ingest the reference document — the patient, conditions, medication
schedule, allergies, care team, and the cross-facility identity map — since
everything else corroborates against it.

**Why now / dependencies:** Commit 03. This is the anchor record; medication
adherence (commit 05/11) needs the schedule, and the identity map (I1) needs the
facility MRNs.

**Scope (files/dirs touched):**
- `src/ingestion/adapters/profile.adapter.ts`
- `src/patients/patients.service.ts` (upsert patient + identifiers)
- `src/reference/reference.service.ts` (conditions, meds, allergies, care team)
- `test/unit/profile.adapter.spec.ts`

**What it maps:**
- `demographics` → `Patient` (name, DOB, sex, height/weight/BMI, city).
- `conditions[]` → `Condition` (ICD-10 I10, E11.65, J45.30, severity, facility).
- `medications[]` → `MedicationSchedule` (name, dose, frequency, `scheduled_time`
  parsed into one-or-more daily times, indication, prescriber). Metformin's
  `"08:00, 20:00"` → two scheduled times; Salbutamol `scheduled_time: null` → PRN.
- `allergies[]` → `Allergy` (Penicillin; **NSAIDs → severe bronchospasm**, C10).
- `care_team[]` → `CareTeamMember` (+ next appointments).
- `conditions[].managing_facility` + record MRNs → seed `patient_identifier`
  entries (KAUH `2016-044891`, SGH `SGH-2019-077234`, SFH `SFH-2005-031442`).

**Key decisions & assumptions:**
- **Profile is the source of truth** for identity, schedule, and safety
  constraints; later sources attach to this patient via the identity map (I1/I2).
- `scheduled_time` strings are parsed into a normalized list of daily HH:MM
  (Asia/Riyadh) so adherence can compare expected vs actual doses.
- **PRN meds (Salbutamol) are excluded from "missed dose" logic** — using an
  inhaler less is not a missed dose. Only scheduled meds count toward adherence.
- Allergies are surfaced later as a safety flag on any care recommendation.

**Verification:**
- Ingest → one `Patient (VTR-00471)`, 3 conditions, 5 med schedules
  (Metformin has 2 daily times), 2 allergies, 3 care-team members,
  3 facility identifiers persisted.
- `test/unit/profile.adapter.spec.ts` asserts Metformin → 2 times, Salbutamol → PRN.

**Commit message:**
`feat(ingestion): ingest patient profile, schedule, allergies, identity map`
