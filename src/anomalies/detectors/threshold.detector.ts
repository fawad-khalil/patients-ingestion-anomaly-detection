import {
  Observation,
  ObservationKind,
} from '../../timeline/entities/observation.entity';
import { formatVitalValue } from '../../timeline/vital-format';
import {
  GlucoseContext,
  Severity,
  classify,
  classifyBpDiastolic,
  classifyBpSystolic,
  resolveThresholds,
  severityRank,
  worseSeverity,
} from '../thresholds';
import { DetectedAnomaly } from '../types';

interface Breach {
  observation: Observation;
  severity: Severity;
}

function inWindow(o: Observation, windowStart: Date, windowEnd: Date): boolean {
  return o.effectiveTime >= windowStart && o.effectiveTime <= windowEnd;
}

/** "morning_fasting"/"fasting" -> fasting, "post_meal" -> post_meal. Unlabeled defaults to the stricter post-meal band (conservative on uncertainty). */
function glucoseContextOf(o: Observation): GlucoseContext {
  const raw = o.raw as { context?: string } | null;
  return /fasting/i.test(raw?.context ?? '') ? 'fasting' : 'post_meal';
}

/** Worst severity first, tie-broken by most recent reading. */
function pickRepresentative(breaching: Breach[]): Breach {
  return breaching.reduce((best, current) =>
    severityRank(current.severity) !== severityRank(best.severity)
      ? severityRank(current.severity) > severityRank(best.severity)
        ? current
        : best
      : current.observation.effectiveTime > best.observation.effectiveTime
        ? current
        : best,
  );
}

function toEvidence(breaching: Breach[]) {
  return breaching.map((b) => ({
    id: b.observation.id,
    value: formatVitalValue(b.observation),
    effectiveTime: b.observation.effectiveTime,
    severity: b.severity,
  }));
}

/**
 * Vitals scanned against global (or per-patient-overridden, see thresholds.ts)
 * thresholds within the window; readings are grouped by kind (and, for
 * glucose, meal context) so repeated breaches surface as one anomaly, not one
 * per reading.
 */
export function detectThresholdAnomalies(
  observations: Observation[],
  patientId: string,
  windowStart: Date,
  windowEnd: Date,
): DetectedAnomaly[] {
  const inRange = observations.filter((o) =>
    inWindow(o, windowStart, windowEnd),
  );

  const anomalies: DetectedAnomaly[] = [];
  const bp = detectBloodPressure(inRange);
  if (bp) anomalies.push(bp);
  anomalies.push(...detectGlucose(inRange, patientId));
  const spo2 = detectSpo2(inRange, patientId);
  if (spo2) anomalies.push(spo2);
  anomalies.push(...detectHeartRateSpikes(inRange, patientId));

  return anomalies;
}

function detectBloodPressure(
  observations: Observation[],
): DetectedAnomaly | null {
  const readings = observations.filter(
    (o) => o.kind === ObservationKind.BloodPressure,
  );
  const breaching: Breach[] = [];
  for (const o of readings) {
    const systolic = o.valueNumeric !== null ? Number(o.valueNumeric) : null;
    const diastolic =
      o.valueSecondary !== null ? Number(o.valueSecondary) : null;
    const severity = worseSeverity(
      systolic !== null ? classifyBpSystolic(systolic) : null,
      diastolic !== null ? classifyBpDiastolic(diastolic) : null,
    );
    if (severity) breaching.push({ observation: o, severity });
  }
  if (breaching.length === 0) return null;

  const worst = pickRepresentative(breaching);
  return {
    category: 'threshold',
    kind: ObservationKind.BloodPressure,
    severity: worst.severity,
    title: `Blood pressure ${worst.severity}: ${formatVitalValue(worst.observation)} mmHg`,
    description: `${breaching.length} of ${readings.length} blood pressure readings in the window are above target; worst/most recent is ${formatVitalValue(worst.observation)} at ${worst.observation.effectiveTime.toISOString()}.`,
    effectiveTime: worst.observation.effectiveTime,
    relatedObservationIds: breaching.map((b) => b.observation.id),
    evidence: { readings: toEvidence(breaching) },
    corroborationCount: breaching.length,
  };
}

function detectGlucose(
  observations: Observation[],
  patientId: string,
): DetectedAnomaly[] {
  const readings = observations.filter(
    (o) => o.kind === ObservationKind.BloodGlucose,
  );
  const byContext = new Map<GlucoseContext, Breach[]>();

  for (const o of readings) {
    if (o.valueNumeric === null) continue;
    const context = glucoseContextOf(o);
    const bands =
      resolveThresholds(patientId, ObservationKind.BloodGlucose, context)
        ?.bands ?? [];
    const severity = classify(Number(o.valueNumeric), bands);
    if (!severity) continue;
    const bucket = byContext.get(context) ?? [];
    bucket.push({ observation: o, severity });
    byContext.set(context, bucket);
  }

  const anomalies: DetectedAnomaly[] = [];
  for (const [context, breaching] of byContext) {
    const worst = pickRepresentative(breaching);
    const label = context === 'fasting' ? 'Fasting' : 'Post-meal';
    anomalies.push({
      category: 'threshold',
      kind: ObservationKind.BloodGlucose,
      severity: worst.severity,
      title: `${label} glucose above target: ${formatVitalValue(worst.observation)} mg/dL`,
      description: `${breaching.length} ${label.toLowerCase()} glucose reading(s) above target in the window: ${breaching
        .map((b) => formatVitalValue(b.observation))
        .join(', ')} mg/dL.`,
      effectiveTime: worst.observation.effectiveTime,
      relatedObservationIds: breaching.map((b) => b.observation.id),
      evidence: { context, readings: toEvidence(breaching) },
      corroborationCount: breaching.length,
    });
  }
  return anomalies;
}

/** Scans the full window's SpO2 history (not just the latest vital) — catalog C5. */
function detectSpo2(
  observations: Observation[],
  patientId: string,
): DetectedAnomaly | null {
  const readings = observations.filter((o) => o.kind === ObservationKind.Spo2);
  const bands = resolveThresholds(patientId, ObservationKind.Spo2)?.bands ?? [];
  const breaching: Breach[] = [];
  for (const o of readings) {
    if (o.valueNumeric === null) continue;
    const severity = classify(Number(o.valueNumeric), bands);
    if (severity) breaching.push({ observation: o, severity });
  }
  if (breaching.length === 0) return null;

  const worst = pickRepresentative(breaching);
  return {
    category: 'threshold',
    kind: ObservationKind.Spo2,
    severity: worst.severity,
    title: `SpO2 borderline: ${formatVitalValue(worst.observation)}% (${worst.severity})`,
    description: `${breaching.length} SpO2 readings dipped to ${worst.observation.valueNumeric}% or below in the window; weighted ${worst.severity} given the patient's asthma history.`,
    effectiveTime: worst.observation.effectiveTime,
    relatedObservationIds: breaching.map((b) => b.observation.id),
    evidence: { readings: toEvidence(breaching) },
    corroborationCount: breaching.length,
  };
}

/** A reading is a spike candidate at >=100bpm; only clusters of >=3 candidates within a trailing 60-minute window are flagged (guards against a single motion-artifact blip). */
function detectHeartRateSpikes(
  observations: Observation[],
  patientId: string,
): DetectedAnomaly[] {
  const bands =
    resolveThresholds(patientId, ObservationKind.HeartRate)?.bands ?? [];
  const candidates = observations
    .filter(
      (o) => o.kind === ObservationKind.HeartRate && o.valueNumeric !== null,
    )
    .filter((o) => classify(Number(o.valueNumeric), bands) !== null)
    .sort((a, b) => a.effectiveTime.getTime() - b.effectiveTime.getTime());

  const clusters: Observation[][] = [];
  let current: Observation[] = [];
  for (const o of candidates) {
    const gapMs =
      current.length === 0
        ? 0
        : o.effectiveTime.getTime() -
          current[current.length - 1].effectiveTime.getTime();
    if (current.length === 0 || gapMs <= 60 * 60 * 1000) {
      current.push(o);
    } else {
      clusters.push(current);
      current = [o];
    }
  }
  if (current.length > 0) clusters.push(current);

  return clusters
    .filter((cluster) => cluster.length >= 3)
    .map((cluster) => {
      const peak = cluster.reduce((max, o) =>
        Number(o.valueNumeric) > Number(max.valueNumeric) ? o : max,
      );
      const last = cluster[cluster.length - 1];
      const severity = classify(Number(peak.valueNumeric), bands) ?? 'moderate';
      return {
        category: 'threshold' as const,
        kind: ObservationKind.HeartRate,
        severity,
        title: `Sustained heart rate elevation: peak ${peak.valueNumeric} bpm`,
        description: `${cluster.length} readings >=100bpm from ${cluster[0].effectiveTime.toISOString()} to ${last.effectiveTime.toISOString()}, peak ${peak.valueNumeric}bpm.`,
        effectiveTime: last.effectiveTime,
        relatedObservationIds: cluster.map((o) => o.id),
        evidence: {
          readings: cluster.map((o) => ({
            id: o.id,
            value: o.valueNumeric,
            effectiveTime: o.effectiveTime,
          })),
          peakValue: peak.valueNumeric,
        },
        corroborationCount: cluster.length,
      };
    });
}
