import { ObservationKind } from '../timeline/entities/observation.entity';

export type Severity = 'critical' | 'high' | 'moderate' | 'info';

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  high: 2,
  moderate: 1,
  info: 0,
};

/** Higher rank = more severe. Used to pick the worse of two tiers / sort ties. */
export function severityRank(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

export function worseSeverity(
  a: Severity | null,
  b: Severity | null,
): Severity | null {
  if (!a) return b;
  if (!b) return a;
  return severityRank(a) >= severityRank(b) ? a : b;
}

export interface ThresholdBand {
  /** Breach if value < low (e.g. hypoglycemia floor). */
  low?: number;
  /** Breach if value >= high. */
  high?: number;
  severity: Severity;
}

export interface KindThresholds {
  /** Checked worst-first; first matching band wins. */
  bands: ThresholdBand[];
}

export type GlucoseContext = 'fasting' | 'post_meal';

/**
 * Blood pressure bands (systolic and diastolic evaluated independently; the
 * worse of the two tiers wins). Critical set at >=160/>=100 rather than the
 * strict ACC/AHA 180/120 "hypertensive crisis" definition — matches the
 * catalog's own framing of 171/101 as "stage-2 / near-crisis, urgent"
 * (confirmed judgment call, see reports/product/12-commit-11-anomaly-detection.md).
 */
const BP_SYSTOLIC_BANDS: ThresholdBand[] = [
  { high: 160, severity: 'critical' },
  { high: 140, severity: 'high' },
  { high: 130, severity: 'moderate' },
];
const BP_DIASTOLIC_BANDS: ThresholdBand[] = [
  { high: 100, severity: 'critical' },
  { high: 90, severity: 'high' },
  { high: 85, severity: 'moderate' },
];

/** Evaluates a value worst-first against descending `high` bands (bands must be sorted high->low). */
export function classify(
  value: number,
  bands: ThresholdBand[],
): Severity | null {
  for (const band of bands) {
    if (band.high !== undefined && value >= band.high) return band.severity;
    if (band.low !== undefined && value < band.low) return band.severity;
  }
  return null;
}

export function classifyBpSystolic(value: number): Severity | null {
  return classify(value, BP_SYSTOLIC_BANDS);
}
export function classifyBpDiastolic(value: number): Severity | null {
  return classify(value, BP_DIASTOLIC_BANDS);
}

/**
 * ADA-style targets. Fasting and post-meal use different targets (U1/F2), so
 * glucose is evaluated per meal-context rather than as one combined band.
 */
const GLUCOSE_FASTING_BANDS: ThresholdBand[] = [
  { high: 250, severity: 'critical' },
  { high: 180, severity: 'high' },
  { high: 130, severity: 'moderate' },
  { low: 70, severity: 'critical' },
];
const GLUCOSE_POST_MEAL_BANDS: ThresholdBand[] = [
  { high: 300, severity: 'critical' },
  { high: 250, severity: 'high' },
  { high: 180, severity: 'moderate' },
  { low: 70, severity: 'critical' },
];

/**
 * Borderline SpO2 (90-94%) is deliberately `moderate` not `high`/`critical` —
 * weighted down by the patient's asthma history (catalog C5). Conservative on
 * uncertainty: never alarm on a dropped/empty reading (M1), only on real values.
 */
const SPO2_BANDS: ThresholdBand[] = [
  { low: 90, severity: 'critical' },
  { low: 95, severity: 'moderate' },
];

/**
 * A single reading >=100bpm isn't itself flagged (see threshold.detector's
 * clustering rule, which requires a sustained run) — this only classifies a
 * candidate breach value. No critical tier is defined: nothing in this
 * dataset sustains tachycardia above ~104bpm; a future critical band (e.g.
 * >=130 sustained) is a natural, undocumented-because-unexercised extension.
 */
const HR_SPIKE_BANDS: ThresholdBand[] = [{ high: 100, severity: 'moderate' }];

/**
 * Per-patient override hook: thresholds are global defaults, but a patient's
 * own baseline (e.g. her own resting HR) can override a kind's bands. No
 * override data exists in this dataset — this is a documented extension
 * point, never exercised by Sara's data.
 */
export interface ThresholdOverride {
  patientId: string;
  kind: ObservationKind;
  context?: GlucoseContext;
  bands: ThresholdBand[];
}

const OVERRIDES: ThresholdOverride[] = [];

export function resolveThresholds(
  patientId: string,
  kind: ObservationKind,
  context?: GlucoseContext,
): KindThresholds | null {
  const override = OVERRIDES.find(
    (o) =>
      o.patientId === patientId && o.kind === kind && o.context === context,
  );
  if (override) return { bands: override.bands };

  switch (kind) {
    case ObservationKind.BloodGlucose:
      return {
        bands:
          context === 'fasting'
            ? GLUCOSE_FASTING_BANDS
            : GLUCOSE_POST_MEAL_BANDS,
      };
    case ObservationKind.Spo2:
      return { bands: SPO2_BANDS };
    case ObservationKind.HeartRate:
      return { bands: HR_SPIKE_BANDS };
    default:
      return null;
  }
}
