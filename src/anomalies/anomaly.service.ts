import { Injectable } from '@nestjs/common';
import { Allergy } from '../reference/entities/allergy.entity';
import { Condition } from '../reference/entities/condition.entity';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { MedicationSchedule } from '../reference/entities/medication-schedule.entity';
import { DocumentFinding } from '../timeline/entities/document-finding.entity';
import {
  Observation,
  ObservationKind,
} from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { WatchListItemDto } from '../snapshot/dto/snapshot.dto';
import { detectAdherenceAnomalies } from './detectors/adherence.detector';
import { detectDocumentFindingAnomalies } from './detectors/document-finding.detector';
import { detectThresholdAnomalies } from './detectors/threshold.detector';
import {
  TREND_CONFIGS,
  buildTrendSeries,
  detectTrend,
  trendToAnomaly,
} from './detectors/trend.detector';
import { severityRank } from './thresholds';
import { DetectedAnomaly } from './types';

export interface AnomalyDetectionInput {
  patientId: string;
  observations: Observation[];
  symptoms: Symptom[];
  medicationEvents: MedicationEvent[];
  schedules: MedicationSchedule[];
  conditions: Condition[];
  allergies: Allergy[];
  findings: DocumentFinding[];
  windowStart: Date;
  windowEnd: Date;
}

const TREND_KINDS: ObservationKind[] = [
  ObservationKind.BloodPressure,
  ObservationKind.HeartRate,
  ObservationKind.Hrv,
];

/** BP trend runs on systolic; other trend kinds are single-valued. */
function trendValueOf(o: Observation): number | null {
  return o.valueNumeric !== null ? Number(o.valueNumeric) : null;
}

function detectTrendAnomalies(
  patientId: string,
  observations: Observation[],
  windowStart: Date,
  windowEnd: Date,
): DetectedAnomaly[] {
  const anomalies: DetectedAnomaly[] = [];
  for (const kind of TREND_KINDS) {
    const config = TREND_CONFIGS[kind];
    if (!config) continue;
    const series = buildTrendSeries(
      observations,
      kind,
      windowStart,
      windowEnd,
      trendValueOf,
    );
    const result = detectTrend(series, config);
    if (result) anomalies.push(trendToAnomaly(patientId, kind, result));
  }
  return anomalies;
}

/** The time range an anomaly's underlying evidence actually spans (grouped threshold/trend anomalies cover more than their single `effectiveTime`). */
function anomalyTimeRange(a: DetectedAnomaly): [Date, Date] {
  const readings = a.evidence.readings as
    { effectiveTime: string | Date }[] | undefined;
  if (Array.isArray(readings) && readings.length > 0) {
    const times = readings.map((r) => new Date(r.effectiveTime).getTime());
    return [new Date(Math.min(...times)), new Date(Math.max(...times))];
  }
  const { startTime, endTime } = a.evidence as {
    startTime?: string | Date;
    endTime?: string | Date;
  };
  if (startTime && endTime) return [new Date(startTime), new Date(endTime)];
  return [a.effectiveTime, a.effectiveTime];
}

function overlapsWindow(a: DetectedAnomaly, start: Date, end: Date): boolean {
  const [rangeStart, rangeEnd] = anomalyTimeRange(a);
  return rangeStart <= end && rangeEnd >= start;
}

const MIN_CORRELATION_SIGNALS = 3;
const ANCHOR_LOOKBACK_MS = 12 * 60 * 60 * 1000;
const ANCHOR_LOOKAHEAD_MS = 4 * 60 * 60 * 1000;
/** A symptom counts as a correlation signal at moderate-or-worse severity — not hardcoded to specific symptom names. */
const SYMPTOM_SEVERITY_FLOOR = 3;

interface SafetyConstraint {
  substance: string;
  reaction: string | null;
  severity: string | null;
  note: string;
}

/** NSAID allergy + asthma (catalog C10) — attached only on the correlated top item, not as a standalone watchList entry. */
function buildSafetyConstraints(
  allergies: Allergy[],
  conditions: Condition[],
): SafetyConstraint[] {
  const nsaidAllergy = allergies.find((a) => /nsaid/i.test(a.substance));
  const hasAsthma = conditions.some(
    (c) => c.icd10 === 'J45.30' || /asthma/i.test(c.name),
  );
  if (!nsaidAllergy || !hasAsthma) return [];
  return [
    {
      substance: nsaidAllergy.substance,
      reaction: nsaidAllergy.reaction,
      severity: nsaidAllergy.severity,
      note: 'Patient has asthma — avoid NSAIDs for symptomatic pain/inflammation relief (bronchospasm risk).',
    },
  ];
}

/**
 * Finds the specific co-occurring signal set around the worst BP threshold
 * breach (rising trend, elevated HR, a delayed antihypertensive dose,
 * moderate+ symptoms, PRN rescue-inhaler use — all matched by schedule
 * metadata/time-window, not hardcoded drug or symptom names) and, if enough
 * of them are present, merges them into ONE top-ranked correlated anomaly —
 * absorbing the constituent BP/HR threshold+trend and delayed-dose anomalies
 * out of the flat list (catalog C1: "correlation over count").
 */
function correlateAcuteHypertensiveEpisode(
  detected: DetectedAnomaly[],
  symptoms: Symptom[],
  medicationEvents: MedicationEvent[],
  schedules: MedicationSchedule[],
  allergies: Allergy[],
  conditions: Condition[],
): DetectedAnomaly[] {
  const bpThreshold = detected.find(
    (a) =>
      a.category === 'threshold' && a.kind === ObservationKind.BloodPressure,
  );
  if (!bpThreshold) return detected;

  const anchor = bpThreshold.effectiveTime;
  const windowStart = new Date(anchor.getTime() - ANCHOR_LOOKBACK_MS);
  const windowEnd = new Date(anchor.getTime() + ANCHOR_LOOKAHEAD_MS);

  const bpTrend = detected.find(
    (a) =>
      a.category === 'trend' &&
      a.kind === ObservationKind.BloodPressure &&
      overlapsWindow(a, windowStart, windowEnd),
  );
  const hrSignals = detected.filter(
    (a) =>
      a.kind === ObservationKind.HeartRate &&
      (a.category === 'threshold' || a.category === 'trend') &&
      overlapsWindow(a, windowStart, windowEnd),
  );
  const delayedAntihypertensive = detected.filter(
    (a) =>
      a.category === 'adherence' &&
      a.evidence.indication === 'Hypertension' &&
      a.effectiveTime >= windowStart &&
      a.effectiveTime <= windowEnd,
  );
  const symptomSignals = symptoms.filter(
    (s) =>
      (s.severity ?? 0) >= SYMPTOM_SEVERITY_FLOOR &&
      s.effectiveTime >= windowStart &&
      s.effectiveTime <= windowEnd,
  );
  const asthmaPrnScheduleIds = new Set(
    schedules
      .filter((s) => s.indication === 'Asthma' && s.isPrn)
      .map((s) => s.id),
  );
  const prnRescueMed = medicationEvents.filter(
    (e) =>
      e.scheduleId !== null &&
      asthmaPrnScheduleIds.has(e.scheduleId) &&
      e.effectiveTime >= windowStart &&
      e.effectiveTime <= windowEnd,
  );

  const candidateGroupsPresent = [
    bpTrend ? 1 : 0,
    hrSignals.length > 0 ? 1 : 0,
    delayedAntihypertensive.length > 0 ? 1 : 0,
    symptomSignals.length > 0 ? 1 : 0,
    prnRescueMed.length > 0 ? 1 : 0,
  ].filter(Boolean).length;
  const signalTypesPresent = 1 + candidateGroupsPresent; // +1 for the BP threshold anchor itself

  if (signalTypesPresent < MIN_CORRELATION_SIGNALS) return detected;

  const absorbed = new Set<DetectedAnomaly>([
    bpThreshold,
    ...(bpTrend ? [bpTrend] : []),
    ...hrSignals,
    ...delayedAntihypertensive,
  ]);

  const descriptionParts = [
    `BP rising to ${bpThreshold.title.split(': ')[1] ?? bpThreshold.title} (${bpThreshold.effectiveTime.toISOString()})`,
  ];
  if (bpTrend)
    descriptionParts.push(`a rising BP trend over the preceding readings`);
  if (hrSignals.length) descriptionParts.push(`elevated resting heart rate`);
  if (symptomSignals.length) {
    descriptionParts.push(
      symptomSignals
        .map(
          (s) =>
            `${s.symptom.replace(/_/g, ' ')} (sev ${s.severity}, ${s.effectiveTime.toISOString()})`,
        )
        .join(', '),
    );
  }
  if (prnRescueMed.length) {
    descriptionParts.push(
      `rescue inhaler use (${prnRescueMed.map((e) => e.effectiveTime.toISOString()).join(', ')})`,
    );
  }
  if (delayedAntihypertensive.length) {
    descriptionParts.push(
      `a delayed antihypertensive dose (${delayedAntihypertensive.map((a) => a.title).join('; ')})`,
    );
  }

  const correlated: DetectedAnomaly = {
    category: 'correlation',
    severity: 'critical',
    title: 'Acute hypertensive episode — consider urgent review',
    description: descriptionParts.join('; ') + '.',
    effectiveTime: bpThreshold.effectiveTime,
    relatedObservationIds: [
      ...bpThreshold.relatedObservationIds,
      ...(bpTrend?.relatedObservationIds ?? []),
      ...hrSignals.flatMap((a) => a.relatedObservationIds),
      ...delayedAntihypertensive.flatMap((a) => a.relatedObservationIds),
      ...symptomSignals.map((s) => s.id),
      ...prnRescueMed.map((e) => e.id),
    ],
    evidence: {
      bloodPressure: bpThreshold.evidence,
      bpTrend: bpTrend?.evidence ?? null,
      restingHr: hrSignals.map((a) => a.evidence),
      delayedDoses: delayedAntihypertensive.map((a) => a.evidence),
      symptoms: symptomSignals.map((s) => ({
        id: s.id,
        symptom: s.symptom,
        severity: s.severity,
        effectiveTime: s.effectiveTime,
      })),
      rescueInhaler: prnRescueMed.map((e) => ({
        id: e.id,
        medicationName: e.medicationName,
        quantity: e.quantity,
        effectiveTime: e.effectiveTime,
      })),
      safetyConstraints: buildSafetyConstraints(allergies, conditions),
    },
    corroborationCount: signalTypesPresent,
  };

  return [...detected.filter((a) => !absorbed.has(a)), correlated];
}

const SEVERITY_BASE: Record<DetectedAnomaly['severity'], number> = {
  critical: 100,
  high: 70,
  moderate: 40,
  info: 10,
};

/** priorityScore = f(severity, recency, corroboration). Recency decays linearly to 0 over 48h; corroboration adds up to +20 (capped at 5 signals). */
export function computePriorityScore(
  anomaly: DetectedAnomaly,
  latest: Date,
): number {
  const hoursAgo = Math.max(
    0,
    (latest.getTime() - anomaly.effectiveTime.getTime()) / 3_600_000,
  );
  const recencyBonus = 20 * Math.max(0, 1 - Math.min(hoursAgo, 48) / 48);
  const corroborationBonus = 5 * Math.min(anomaly.corroborationCount - 1, 4);
  return Math.round(
    SEVERITY_BASE[anomaly.severity] + recencyBonus + corroborationBonus,
  );
}

function rankAndFormat(
  detected: DetectedAnomaly[],
  latest: Date,
): WatchListItemDto[] {
  return detected
    .map((a) => ({
      anomaly: a,
      priorityScore: computePriorityScore(a, latest),
    }))
    .sort((x, y) => {
      if (x.priorityScore !== y.priorityScore)
        return y.priorityScore - x.priorityScore;
      const severityDiff =
        severityRank(y.anomaly.severity) - severityRank(x.anomaly.severity);
      if (severityDiff !== 0) return severityDiff;
      return (
        y.anomaly.effectiveTime.getTime() - x.anomaly.effectiveTime.getTime()
      );
    })
    .map(({ anomaly, priorityScore }) => ({
      category: anomaly.category,
      severity: anomaly.severity,
      priorityScore,
      title: anomaly.title,
      description: anomaly.description,
      effectiveTime: anomaly.effectiveTime,
      relatedObservationIds: anomaly.relatedObservationIds,
      evidence: anomaly.evidence,
    }));
}

/** Pure orchestration: runs all 4 detectors, correlates, ranks. Unit-testable without Nest DI. */
export function detectAnomalies(
  input: AnomalyDetectionInput,
): DetectedAnomaly[] {
  const {
    patientId,
    observations,
    symptoms,
    medicationEvents,
    schedules,
    conditions,
    allergies,
    findings,
    windowStart,
    windowEnd,
  } = input;

  const detected: DetectedAnomaly[] = [
    ...detectThresholdAnomalies(
      observations,
      patientId,
      windowStart,
      windowEnd,
    ),
    ...detectAdherenceAnomalies(
      schedules,
      medicationEvents,
      windowStart,
      windowEnd,
    ),
    ...detectTrendAnomalies(patientId, observations, windowStart, windowEnd),
    ...detectDocumentFindingAnomalies(findings),
  ];

  return correlateAcuteHypertensiveEpisode(
    detected,
    symptoms,
    medicationEvents,
    schedules,
    allergies,
    conditions,
  );
}

@Injectable()
export class AnomalyService {
  detect(input: AnomalyDetectionInput): WatchListItemDto[] {
    return rankAndFormat(detectAnomalies(input), input.windowEnd);
  }
}
