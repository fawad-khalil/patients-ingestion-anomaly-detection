# Commit 08 — PDF renal ultrasound + echocardiogram

**Goal:** Prove format tolerance by ingesting two further, distinct PDF layouts —
the SGH renal Doppler (narrative + inline measurements) and the Fakeeh echo
(measurements table + narrative) — capturing key measurements and impressions.

**Why now / dependencies:** Commit 07 (registry + PDF adapter). Demonstrates the
"add a parser per layout" extensibility claim.

**Scope (files/dirs touched):**
- `src/ingestion/pdf/parsers/sgh-renal.parser.ts`
- `src/ingestion/pdf/parsers/fakeeh-echo.parser.ts`
- `test/unit/sgh-renal.parser.spec.ts`, `test/unit/fakeeh-echo.parser.spec.ts`

**Renal ultrasound (`data/renal_ultrasound_sgh.pdf`) captures:**
- Metadata: SGH, MRN `SGH-2019-077234`, exam date `25/03/2026`, referrer Endocrinology.
- Measurements → `DocumentFinding`: kidney sizes; cortical thickness; **RI 0.72
  (R) / 0.74 (L)** (upper-normal 0.70 → flag); clinical-indication labs echoed in
  the report (**creatinine 1.1, eGFR 62, ACR 47.4**).
- Impressions (narrative → `DocumentFinding(finding)`): early diabetic
  nephropathy; mildly elevated RI; simple Bosniak I cyst (benign, no follow-up).

**Echocardiogram (`data/echocardiogram_fakeeh.pdf`) captures:**
- Metadata: SFH, MRN `SFH-2005-031442`, study date `18/02/2026`.
- Measurements table → `DocumentFinding`: **IVSd 13 / PWd 12 (↑ LVH)**, **EF 58%**,
  **LV Mass Index 118 (↑)**, LA 42 (↑), **E/A 0.8**, Deceleration 240 ms (↑).
- Impressions: concentric LVH; preserved EF; **Grade I diastolic dysfunction**;
  hypertensive heart disease.

**Key decisions & assumptions:**
- **Each layout = its own parser**; both emit into the same `ClinicalDocument` /
  `DocumentFinding` model, so downstream code is layout-agnostic.
- **Narrative impressions are captured as discrete findings** (split on the
  numbered impression list), tagged `significance` where clearly abnormal — this
  is what anomaly detection (commit 11, C7/C8) consumes.
- **Measurements flagged against the report's stated normal range** where present
  (RI > 0.70, IVSd > 11, etc.); no external range tables invented.
- Dates are old relative to the 48h window (echo Feb, renal Mar) — kept with true
  `effectiveTime`; snapshot treats them as background history, not "current vitals."

**Verification:**
- Ingest → two `ClinicalDocument`s with findings; RI, EF, IVSd, eGFR present.
- Specs assert RI 0.72/0.74 flagged, EF 58% captured, "Grade I diastolic
  dysfunction" and "diabetic nephropathy" present as findings.

**Commit message:**
`feat(ingestion): add SGH renal and Fakeeh echo PDF parsers`
