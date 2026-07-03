# Commit 07 — PDF framework + CBC lab (`data/lab_cbc_kauh.pdf`)

**Goal:** Establish layout-tolerant PDF extraction and ingest the KAUH CBC —
capturing quantitative lab values **with their reference ranges** and flagging
out-of-range results.

**Why now / dependencies:** Commit 03 (framework) + 04 (patient). First of three
PDF layouts; sets the parser-registry pattern.

**Scope (files/dirs touched):**
- `src/ingestion/pdf/pdf-text.ts` — extract text/layout (`pdf-parse` or `pdfjs-dist`)
- `src/ingestion/pdf/parser-registry.ts` — map a document to its parser by detected hospital/report type
- `src/ingestion/pdf/parsers/kauh-cbc.parser.ts`
- `src/ingestion/adapters/pdf.adapter.ts` — generic: text → registry → findings/measurements
- `test/unit/kauh-cbc.parser.spec.ts`

**What it captures (into `ClinicalDocument` + `DocumentFinding`):**
- Document metadata: facility (KAUH), report type (CBC), test date `01/04/2026`,
  MRN `2016-044891` → identity map.
- Analyte rows → `DocumentFinding(measurement)`: name, value, unit, reference
  range, and a computed `outOfRange` flag.
- Flagged low: **Hb 11.8** (12–15), **HCT 35.2** (36–46), **MCH 28.8** (32–36).
  (Also note the report's own odd ranges, e.g. Lymphocytes %, are captured as
  printed — we record source data faithfully, not "correct" it.)

**Key decisions & assumptions:**
- **Parser registry keyed by hospital + report type**, selected via header
  detection — realizes "handle format variation rather than a single template."
  Adding a hospital = adding a parser, nothing else changes.
- **Reference ranges are captured, not hard-coded** — flagging uses the range
  printed on the report, which is lab-specific (clinical correctness).
- **Bilingual headers**: parse the English analyte column; Arabic
  (النتيجة/المعدل الطبيعي) tolerated/ignored. Documented as a known limitation for
  Arabic-primary reports (interview topic: onboarding a non-English hospital).
- Table parsing is tolerant of the value/range column order; each row validated
  (numeric value + parseable range) before emitting; unparseable rows → warning,
  not crash.

**Verification:**
- Ingest → `ClinicalDocument(KAUH CBC)` + ~25 `DocumentFinding` rows.
- Spec asserts Hb/HCT/MCH parsed with ranges and `outOfRange=true`; WBC 7.20 →
  `outOfRange=false`.
- Unparseable/garbled row (if any) surfaces as a warning in `IngestionReport`.

**Commit message:**
`feat(ingestion): add PDF parser registry and KAUH CBC extraction`
