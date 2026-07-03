# Commit 06 — Wearable ingestion (Apple Health XML)

**Goal:** Parse the Apple Health export's per-record-type structure into
observations, handling duplicates, out-of-order records, empty values, device
gaps, and a second device (Fitbit).

**Why now / dependencies:** Commit 04 (patient anchor). Largest, messiest source.

**Scope (files/dirs touched):**
- `src/ingestion/adapters/apple-health.adapter.ts` — streaming XML parse (`sax`/`fast-xml-parser`)
- `src/ingestion/adapters/apple-health.record-map.ts` — record-type → `kind` map
- `test/unit/apple-health.adapter.spec.ts`

**Record-type mapping:**
| Apple Health type | `kind` | Unit handling |
|-------------------|--------|---------------|
| `HKQuantityTypeIdentifierHeartRate` | `heart_rate` | bpm |
| `HKQuantityTypeIdentifierOxygenSaturation` | `spo2` | fraction → % (U2) |
| `HKQuantityTypeIdentifierStepCount` | `steps` | count (bucketed) |
| `HKQuantityTypeIdentifierHeartRateVariabilitySDNN` | `hrv` | ms |
| `HKCategoryTypeIdentifierSleepAnalysis` | `sleep` | stage + interval |

**Key decisions & assumptions:**
- **Streaming parse** (not load-whole-DOM) — right habit even though the file is
  small; the record-per-line structure suits SAX.
- **Dedup D1/D3**: natural key `heart_rate + startDate + source(+device)`; the
  twice-recorded 10:15:22 HR collapses to one; `creationDate` ignored for keying.
- **Out-of-order D2**: adapter emits records as found; ordering is a query
  concern (`ORDER BY effectiveTime`). The trailing out-of-order block and the
  odd late 20:30 HR ingest correctly.
- **Empty value M1**: the `value=""` SpO₂ record is **dropped** with a warning in
  `IngestionReport`; never coerced to 0.
- **Multi-device P1/P2**: Fitbit HR+SpO₂ and iPhone step aggregate are kept with
  their own `source`/`sourceDevice`. Steps: to avoid double counting (Watch
  hourly buckets vs iPhone 6h bucket), we **prefer Apple Watch** step buckets and
  flag the iPhone aggregate as overlapping (kept, but excluded from step rollups).
- **Sleep** stored as staged intervals (Core/Deep/REM/Awake) for a sleep summary;
  gaps left as gaps (M2), not interpolated.
- **HR motion context** (`0` sedentary / `1` active) retained in `raw` — lets
  anomaly logic prefer resting HR for trend detection (C3).

**Verification:**
- Ingest → per-`kind` counts logged; duplicate HR at 10:15:22 → single row.
- Spec asserts: empty SpO₂ dropped (warning present); Fitbit record has
  `source=fitbit`; SpO₂ values stored as % (94–98, not 0.94–0.98).
- Sleep intervals for nights of 04-08 and 04-09 present with stages.

**Commit message:**
`feat(ingestion): parse Apple Health XML with dedup, gaps, and multi-device`
