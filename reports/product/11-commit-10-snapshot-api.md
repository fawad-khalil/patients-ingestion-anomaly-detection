# Commit 10 — Health snapshot API

**Goal:** Expose `GET /patients/:id/snapshot` returning a structured current
health snapshot that answers the five questions in the brief.

**Why now / dependencies:** Commits 04–09 (data present). Anomalies (11) attach
to this response next.

**Scope (files/dirs touched):**
- `src/snapshot/snapshot.controller.ts` — `GET /patients/:id/snapshot`
- `src/snapshot/snapshot.service.ts`
- `src/snapshot/dto/snapshot.dto.ts`
- `test/e2e/snapshot.e2e-spec.ts`

**Response shape (sections map 1:1 to the brief's questions):**
```jsonc
{
  "patient": { "id": "VTR-00471", "name": "...", "age": 55, "conditions": [...] },
  "latestVitals": [        // Q1: most recent per kind, with provenance
    { "kind": "blood_pressure", "value": "171/101", "unit": "mmHg",
      "effectiveTime": "2026-04-09T19:00:00Z", "source": "manual",
      "captureMethod": "self_reported" }
    // + heart_rate, spo2, blood_glucose, hrv, steps ...
  ],
  "medicationAdherence": { // Q2: expected vs actual over 48h
    "windowHours": 48,
    "perMedication": [
      { "name": "Metformin", "expectedDoses": 4, "takenDoses": 4, "delayed": [...] },
      { "name": "Amlodipine", "expectedDoses": 2, "takenDoses": 2,
        "delayed": ["2026-04-09 dose taken 11:45 vs 08:00"] }
    ]
  },
  "symptoms": [ ... ],     // Q3: reported symptoms w/ severity + time
  "clinicalFindings": [ ... ], // Q4: ranked key findings from documents
  "watchList": [ ... ]     // Q5: filled by anomaly engine (commit 11)
}
```

**Key decisions & assumptions:**
- **"Latest vital" = most recent observation per `kind`**, each carrying full
  provenance (source, captureMethod, time) — directly answers "when and how
  captured" (clinical attribution requirement).
- **48h window** is relative to the latest data timestamp (data is historical), so
  the snapshot is reproducible regardless of wall-clock run time. Documented.
- **Adherence** compares `MedicationSchedule` expected times (commit 04) against
  matched `MedicationEvent`s (commit 05); a dose is `taken` if within a tolerance
  window, `delayed` if late beyond it, `missed` if absent. PRN meds excluded.
- **Clinical findings ranked** by clinical significance (abnormal > normal;
  cardiac/renal > incidental cyst) so the top of the list is the actionable part.
- **Documents older than the 48h window** appear under `clinicalFindings`
  (background), never under `latestVitals` (current) — avoids implying a Feb echo
  is a "current vital."

**Verification:**
- `test/e2e/snapshot.e2e-spec.ts` (after ingesting all sources): asserts all five
  sections present; `latestVitals` BP = 171/101 from `manual` at 19:00;
  Amlodipine adherence shows the 04-09 delay; `clinicalFindings` includes renal
  + echo + CBC items.
- `curl localhost:3000/patients/VTR-00471/snapshot` returns the documented shape.

**Commit message:**
`feat(snapshot): add health snapshot endpoint with provenance and adherence`
