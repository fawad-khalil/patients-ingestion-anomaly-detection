# Commit 09 — Chest X-ray image (`data/PHOTO-2026-05-25-18-43-01.jpg`)

**Goal:** Ingest the seventh source — a **photo of the KAUH chest X-ray report**
(not a PDF) — into the same document/finding model, and make an explicit,
timebox-aware decision about image text extraction.

**Why now / dependencies:** Commit 08 (document model + registry). Isolated last
so the OCR decision doesn't block the PDF pipeline.

**Scope (files/dirs touched):**
- `src/ingestion/adapters/image-report.adapter.ts`
- `src/ingestion/pdf/parsers/kauh-chest-xray.parser.ts` (reused text parser for the transcribed text)
- `data/transcriptions/kauh-chest-xray.txt` (see decision)
- `test/unit/kauh-chest-xray.parser.spec.ts`

**What it captures (into `ClinicalDocument` + `DocumentFinding`):**
- Metadata: KAUH, MRN `2016-044891`, test date `30/03/2026`, PA & Lateral chest X-ray.
- Measurements: **CTR 0.54 (prior 0.52)** → mild cardiomegaly, slightly progressed.
- Findings/impression: mild cardiomegaly with LV configuration; bilateral
  peribronchial thickening (asthma); mild aortic unfolding; no acute process.

**Key decisions & assumptions (the core of this commit):**
- **Recommended for the 5h timebox: transcription-backed ingestion.** Store a
  committed `.txt` transcription of the report text and run it through the same
  text parser used for PDFs. This keeps the finding data flowing into the model
  and the pipeline uniform, and is honestly labeled as a manual step.
- **OCR is named as the extension path, not built now.** Rationale to record in
  the write-up: OCR on a photographed document (glare, skew, gradient background
  visible in this image) is its own reliability project; wiring `tesseract.js`
  behind the same `ImageReportAdapter` interface is a later swap that changes
  nothing downstream. This is a deliberate prioritization tradeoff.
- **Provenance is honest**: `captureMethod = imaging`, `source = KAUH`,
  `extraction = manual_transcription` recorded in `raw` so no one mistakes the
  transcription for automated extraction.
- Same document/finding model as PDFs → the snapshot/anomaly layers don't know or
  care that this source was an image.

**Verification:**
- Ingest → `ClinicalDocument(KAUH chest X-ray)` with CTR + cardiomegaly +
  peribronchial-thickening findings.
- Spec asserts CTR 0.54 captured and "cardiomegaly" finding present.
- `raw.extraction == "manual_transcription"` recorded.

**Commit message:**
`feat(ingestion): ingest chest X-ray image via transcription-backed adapter`
