# Commit 11 — Anomaly detection

**Goal:** Detect anomalies across the timeline — threshold breaches, missed/delayed
meds, directional trends, and significant document findings — rank them, correlate
across sources, and surface them in the snapshot `watchList`.

**Why now / dependencies:** Commit 10 (snapshot to surface into). Final core feature.

**Scope (files/dirs touched):**
- `src/anomalies/anomaly.service.ts` — orchestrates detectors, ranks, correlates
- `src/anomalies/detectors/threshold.detector.ts`
- `src/anomalies/detectors/adherence.detector.ts`
- `src/anomalies/detectors/trend.detector.ts`
- `src/anomalies/detectors/document-finding.detector.ts`
- `src/anomalies/thresholds.ts` — clinical thresholds (with source rationale comments)
- `test/e2e/anomalies.e2e-spec.ts`, `test/unit/trend.detector.spec.ts`

**Detectors:**
1. **Threshold** — vitals outside clinically relevant bounds. Examples from data:
   BP `171/101` (stage-2 / near-crisis), fasting glucose `168/182` (>130 target),
   post-meal `~231` (>180), SpO₂ `94%` (<95 borderline, weighted down by asthma
   context), resting HR spikes. Thresholds are **global defaults**, but the design
   allows patient-specific overrides (see decisions).
2. **Adherence** — reuses commit 10's expected-vs-actual: flags the 04-09
   Amlodipine/Losartan dose taken 11:45 vs 08:00 (significantly delayed
   antihypertensive on a day BP spiked — clinically relevant).
3. **Trend** — a vital moving consistently one direction across ≥N readings:
   BP rising across 04-09 (148/92 → 162/98 → 171/101), resting HR baseline rising
   (60s→90s–100s across the two days), **HRV declining 72→25 ms**. Uses monotonic
   run + slope over the window.
4. **Document findings** — significant abnormal findings from commits 07–09:
   early diabetic nephropathy (eGFR 62, ACR 47.4), LVH + diastolic dysfunction,
   mild cardiomegaly progression, anemia (Hb 11.8).

**Prioritization & correlation (the judgment part):**
- Each anomaly gets a **severity** (`critical`/`high`/`moderate`/`info`) and a
  **priority score** = f(clinical severity, recency, corroboration count).
- **Cross-source correlation**: the engine groups co-occurring signals into one
  ranked item. The headline: **rising BP (wearable resting HR ↑ + manual BP ↑) +
  dizziness (sev 6) + chest tightness (sev 4) + salbutamol use + delayed
  antihypertensive**, all on 04-09 afternoon/evening → a single top-priority
  "acute hypertensive episode — consider urgent review" watch item (catalog C1).
- **Safety cross-check**: NSAID allergy + asthma (C10) attached as a constraint on
  any anti-inflammatory suggestion.

**Key decisions & assumptions:**
- **Thresholds global by default, overridable per patient** — documented tradeoff:
  population thresholds are safe defaults; patient baselines (e.g. her own resting
  HR) improve trend sensitivity and reduce false positives. Baseline-relative
  trend detection is a light nod to patient-specific behavior.
- **Conservative on uncertainty**: borderline SpO₂ 94% is `moderate`, not
  `critical`; the empty/dropped SpO₂ (M1) is never a false alarm.
- **Correlation over count**: three related signals surface as one high-priority
  item, not three medium ones — avoids alert fatigue, reflects clinical reality.
- Detectors are independent + registered like adapters → adding a detector is
  additive.

**Verification:**
- `test/e2e/anomalies.e2e-spec.ts`: asserts the acute-hypertensive correlated item
  ranks first; BP threshold + rising-trend + delayed-med all detected; HRV
  decline detected; renal/echo findings present; SpO₂ 94% is `moderate`.
- `test/unit/trend.detector.spec.ts`: synthetic ascending series flagged, flat/noisy not.
- Snapshot `watchList` is populated and ranked.

**Commit message:**
`feat(anomalies): add threshold, trend, adherence, and document detectors with correlation`
