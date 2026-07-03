# Vitarc — Architecture Write-up

## Key architectural decisions & why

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

## Tradeoffs considered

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
  memory (see `docs/SCALE.md`).

## What we chose not to build & why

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

## Clinical-awareness callouts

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

## LLM / agent integration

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
