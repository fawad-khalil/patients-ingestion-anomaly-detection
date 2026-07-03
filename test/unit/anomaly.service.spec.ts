import {
  AnomalyDetectionInput,
  AnomalyService,
  computePriorityScore,
  detectAnomalies,
} from '../../src/anomalies/anomaly.service';
import { DetectedAnomaly } from '../../src/anomalies/types';
import {
  CaptureMethod,
  Observation,
  ObservationKind,
} from '../../src/timeline/entities/observation.entity';
import { Symptom } from '../../src/timeline/entities/symptom.entity';
import { MedicationSchedule } from '../../src/reference/entities/medication-schedule.entity';
import { MedicationEvent } from '../../src/reference/entities/medication-event.entity';
import { Condition } from '../../src/reference/entities/condition.entity';
import { Allergy } from '../../src/reference/entities/allergy.entity';

const PATIENT_ID = 'p1';
const ANCHOR = new Date('2026-04-09T19:00:00.000Z');
let seq = 0;

function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}${seq}`;
}

function observation(overrides: Partial<Observation>): Observation {
  return {
    id: nextId('obs'),
    patientId: PATIENT_ID,
    patient: undefined,
    valueSecondary: null,
    unit: '',
    source: 'wearable',
    sourceDevice: null,
    captureMethod: CaptureMethod.Wearable,
    raw: {},
    dedupeKey: nextId('dedupe'),
    qualityFlags: null,
    createdAt: new Date(),
    ...overrides,
  } as Observation;
}

function bp(
  effectiveTime: Date,
  systolic: number,
  diastolic: number,
): Observation {
  return observation({
    kind: ObservationKind.BloodPressure,
    valueNumeric: String(systolic),
    valueSecondary: String(diastolic),
    unit: 'mmHg',
    effectiveTime,
    source: 'manual',
    captureMethod: CaptureMethod.SelfReported,
  });
}

function hr(effectiveTime: Date, value: number): Observation {
  return observation({
    kind: ObservationKind.HeartRate,
    valueNumeric: String(value),
    unit: 'bpm',
    effectiveTime,
  });
}

function hrv(effectiveTime: Date, value: number): Observation {
  return observation({
    kind: ObservationKind.Hrv,
    valueNumeric: String(value),
    unit: 'ms',
    effectiveTime,
  });
}

function symptom(overrides: Partial<Symptom>): Symptom {
  return {
    id: nextId('sym'),
    patientId: PATIENT_ID,
    patient: undefined,
    notes: null,
    source: 'manual',
    captureMethod: CaptureMethod.SelfReported,
    raw: {},
    dedupeKey: nextId('dedupe'),
    qualityFlags: null,
    createdAt: new Date(),
    ...overrides,
  } as Symptom;
}

function schedule(overrides: Partial<MedicationSchedule>): MedicationSchedule {
  return {
    id: nextId('sched'),
    patientId: PATIENT_ID,
    patient: undefined,
    dose: null,
    frequency: null,
    scheduledTimes: [],
    isPrn: false,
    indication: null,
    prescriber: null,
    startDate: null,
    raw: null,
    createdAt: new Date(),
    ...overrides,
  } as MedicationSchedule;
}

function medicationEvent(overrides: Partial<MedicationEvent>): MedicationEvent {
  return {
    id: nextId('evt'),
    patientId: PATIENT_ID,
    patient: undefined,
    scheduleId: null,
    schedule: null,
    dose: null,
    quantity: null,
    source: 'manual',
    captureMethod: CaptureMethod.SelfReported,
    dedupeKey: nextId('dedupe'),
    raw: {},
    createdAt: new Date(),
    ...overrides,
  } as MedicationEvent;
}

function condition(overrides: Partial<Condition>): Condition {
  return {
    id: nextId('cond'),
    patientId: PATIENT_ID,
    patient: undefined,
    icd10: null,
    status: null,
    severity: null,
    diagnosedDate: null,
    managingFacility: null,
    raw: null,
    createdAt: new Date(),
    ...overrides,
  } as Condition;
}

function allergy(overrides: Partial<Allergy>): Allergy {
  return {
    id: nextId('all'),
    patientId: PATIENT_ID,
    patient: undefined,
    reaction: null,
    severity: null,
    raw: null,
    createdAt: new Date(),
    ...overrides,
  } as Allergy;
}

/** Base input with an empty timeline; tests layer on the signals they need. */
function baseInput(
  overrides: Partial<AnomalyDetectionInput>,
): AnomalyDetectionInput {
  return {
    patientId: PATIENT_ID,
    observations: [],
    symptoms: [],
    medicationEvents: [],
    schedules: [],
    conditions: [],
    allergies: [],
    findings: [],
    windowStart: new Date('2026-04-05T00:00:00.000Z'),
    windowEnd: new Date('2026-04-09T20:00:00.000Z'),
    ...overrides,
  };
}

/** A rising BP series (5 points, 2h apart) ending at the ANCHOR critical breach. */
function risingBpSeries(): Observation[] {
  return [
    bp(new Date('2026-04-09T11:00:00.000Z'), 148, 80),
    bp(new Date('2026-04-09T13:00:00.000Z'), 155, 80),
    bp(new Date('2026-04-09T15:00:00.000Z'), 162, 80),
    bp(new Date('2026-04-09T17:00:00.000Z'), 168, 80),
    bp(ANCHOR, 171, 101),
  ];
}

/** 3 heart-rate readings >=100bpm within a trailing 60-minute window, near the anchor. */
function hrSpikeCluster(): Observation[] {
  return [
    hr(new Date('2026-04-09T18:30:00.000Z'), 105),
    hr(new Date('2026-04-09T18:45:00.000Z'), 110),
    hr(ANCHOR, 112),
  ];
}

describe('detectAnomalies — acute hypertensive correlation', () => {
  it('merges >=3 co-occurring signals into one top-ranked correlation item, absorbing the constituents', () => {
    const hypertensionSchedule = schedule({
      name: 'Amlodipine',
      scheduledTimes: ['08:00'],
      indication: 'Hypertension',
    });
    const asthmaSchedule = schedule({
      name: 'Salbutamol',
      isPrn: true,
      indication: 'Asthma',
    });
    const delayedDose = medicationEvent({
      scheduleId: hypertensionSchedule.id,
      medicationName: 'Amlodipine',
      effectiveTime: new Date('2026-04-09T11:45:00.000Z'),
    });
    const rescueInhaler = medicationEvent({
      scheduleId: asthmaSchedule.id,
      medicationName: 'Salbutamol',
      effectiveTime: new Date('2026-04-09T18:15:00.000Z'),
      quantity: '2',
    });
    const dizziness = symptom({
      symptom: 'dizziness',
      severity: 6,
      effectiveTime: new Date('2026-04-09T18:00:00.000Z'),
    });

    const detected = detectAnomalies(
      baseInput({
        observations: [...risingBpSeries(), ...hrSpikeCluster()],
        symptoms: [dizziness],
        medicationEvents: [delayedDose, rescueInhaler],
        schedules: [hypertensionSchedule, asthmaSchedule],
        allergies: [],
        conditions: [],
      }),
    );

    const correlated = detected.filter((a) => a.category === 'correlation');
    expect(correlated).toHaveLength(1);
    expect(correlated[0].severity).toBe('critical');
    expect(correlated[0].title).toBe(
      'Acute hypertensive episode — consider urgent review',
    );

    // Constituents are absorbed, not left as standalone entries.
    expect(
      detected.some(
        (a) =>
          a.category === 'threshold' &&
          a.kind === ObservationKind.BloodPressure,
      ),
    ).toBe(false);
    expect(
      detected.some(
        (a) =>
          a.category === 'trend' && a.kind === ObservationKind.BloodPressure,
      ),
    ).toBe(false);
    expect(detected.some((a) => a.kind === ObservationKind.HeartRate)).toBe(
      false,
    );
    expect(
      detected.some(
        (a) =>
          a.category === 'adherence' &&
          a.evidence.indication === 'Hypertension',
      ),
    ).toBe(false);
  });

  it('attaches NSAID/asthma safety constraints only when both are present', () => {
    const hypertensionSchedule = schedule({
      name: 'Amlodipine',
      scheduledTimes: ['08:00'],
      indication: 'Hypertension',
    });
    const asthmaSchedule = schedule({
      name: 'Salbutamol',
      isPrn: true,
      indication: 'Asthma',
    });
    const delayedDose = medicationEvent({
      scheduleId: hypertensionSchedule.id,
      medicationName: 'Amlodipine',
      effectiveTime: new Date('2026-04-09T11:45:00.000Z'),
    });
    const rescueInhaler = medicationEvent({
      scheduleId: asthmaSchedule.id,
      medicationName: 'Salbutamol',
      effectiveTime: new Date('2026-04-09T18:15:00.000Z'),
    });
    const dizziness = symptom({
      symptom: 'dizziness',
      severity: 6,
      effectiveTime: new Date('2026-04-09T18:00:00.000Z'),
    });

    const withBoth = detectAnomalies(
      baseInput({
        observations: [...risingBpSeries(), ...hrSpikeCluster()],
        symptoms: [dizziness],
        medicationEvents: [delayedDose, rescueInhaler],
        schedules: [hypertensionSchedule, asthmaSchedule],
        allergies: [allergy({ substance: 'NSAIDs', reaction: 'hives' })],
        conditions: [condition({ name: 'Asthma', icd10: 'J45.30' })],
      }),
    );
    const correlatedWithBoth = withBoth.find(
      (a) => a.category === 'correlation',
    );
    expect(correlatedWithBoth?.evidence.safetyConstraints).toEqual([
      expect.objectContaining({ substance: 'NSAIDs' }),
    ]);

    const withoutAsthma = detectAnomalies(
      baseInput({
        observations: [...risingBpSeries(), ...hrSpikeCluster()],
        symptoms: [dizziness],
        medicationEvents: [delayedDose, rescueInhaler],
        schedules: [hypertensionSchedule, asthmaSchedule],
        allergies: [allergy({ substance: 'NSAIDs', reaction: 'hives' })],
        conditions: [],
      }),
    );
    const correlatedWithoutAsthma = withoutAsthma.find(
      (a) => a.category === 'correlation',
    );
    expect(correlatedWithoutAsthma?.evidence.safetyConstraints).toEqual([]);
  });

  it('does not correlate when fewer than 3 signal types are present', () => {
    const detected = detectAnomalies(
      baseInput({
        observations: [...risingBpSeries()],
      }),
    );

    expect(detected.some((a) => a.category === 'correlation')).toBe(false);
    expect(
      detected.some(
        (a) =>
          a.category === 'threshold' &&
          a.kind === ObservationKind.BloodPressure,
      ),
    ).toBe(true);
  });

  it('detects a falling HRV trend independently when it does not overlap the hypertensive window', () => {
    const hrvSeries = [
      hrv(new Date('2026-04-06T00:00:00.000Z'), 75),
      hrv(new Date('2026-04-06T02:00:00.000Z'), 70),
      hrv(new Date('2026-04-06T04:00:00.000Z'), 60),
      hrv(new Date('2026-04-06T06:00:00.000Z'), 50),
      hrv(new Date('2026-04-06T08:00:00.000Z'), 40),
      hrv(new Date('2026-04-06T10:00:00.000Z'), 25),
    ];

    const detected = detectAnomalies(baseInput({ observations: hrvSeries }));

    const hrvTrend = detected.find(
      (a) => a.category === 'trend' && a.kind === ObservationKind.Hrv,
    );
    expect(hrvTrend).toBeDefined();
    expect(hrvTrend?.title).toMatch(/falling/i);
  });

  it('passes document findings through untouched', () => {
    const findings: AnomalyDetectionInput['findings'] = [
      {
        id: 'f1',
        documentId: 'd1',
        patientId: PATIENT_ID,
        document: {
          facility: 'SGH',
          reportType: 'renal_ultrasound',
          effectiveTime: new Date('2026-02-01T00:00:00.000Z'),
        },
        name: 'Impression',
        valueNumeric: null,
        unit: null,
        referenceLow: null,
        referenceHigh: null,
        referenceText: null,
        outOfRange: null,
        significance: 'abnormal',
        text: 'Early diabetic nephropathy.',
        raw: {},
        createdAt: new Date(),
      } as unknown as AnomalyDetectionInput['findings'][number],
    ];

    const detected = detectAnomalies(baseInput({ findings }));
    expect(detected.some((a) => a.category === 'document_finding')).toBe(true);
  });
});

describe('computePriorityScore', () => {
  function anomaly(overrides: Partial<DetectedAnomaly>): DetectedAnomaly {
    return {
      category: 'threshold',
      severity: 'high',
      title: 't',
      description: 'd',
      effectiveTime: ANCHOR,
      relatedObservationIds: [],
      evidence: {},
      corroborationCount: 1,
      ...overrides,
    };
  }

  it('gives full recency bonus at the latest timestamp', () => {
    const score = computePriorityScore(
      anomaly({
        severity: 'high',
        effectiveTime: ANCHOR,
        corroborationCount: 1,
      }),
      ANCHOR,
    );
    // 70 (high base) + 20 (recency) + 0 (corroboration floor)
    expect(score).toBe(90);
  });

  it('gives zero recency bonus 48h+ before latest', () => {
    const score = computePriorityScore(
      anomaly({
        severity: 'high',
        effectiveTime: new Date(ANCHOR.getTime() - 48 * 3_600_000),
        corroborationCount: 1,
      }),
      ANCHOR,
    );
    expect(score).toBe(70);
  });

  it('caps the corroboration bonus at +20 for 5+ signals', () => {
    const scoreAtFive = computePriorityScore(
      anomaly({
        severity: 'high',
        effectiveTime: ANCHOR,
        corroborationCount: 5,
      }),
      ANCHOR,
    );
    const scoreAtTen = computePriorityScore(
      anomaly({
        severity: 'high',
        effectiveTime: ANCHOR,
        corroborationCount: 10,
      }),
      ANCHOR,
    );
    expect(scoreAtFive).toBe(110);
    expect(scoreAtTen).toBe(110);
  });
});

describe('AnomalyService.detect — ranking', () => {
  it('sorts the watch list by descending priority score', () => {
    const watchList = new AnomalyService().detect(
      baseInput({
        observations: [
          // moderate glucose breach, far in the past -> low score
          observation({
            kind: ObservationKind.BloodGlucose,
            valueNumeric: '140',
            unit: 'mg/dL',
            effectiveTime: new Date('2026-04-05T09:00:00.000Z'),
            raw: { context: 'fasting' },
          }),
          // critical BP breach, recent -> high score
          bp(ANCHOR, 171, 101),
          // critical low SpO2, recent -> also high score
          observation({
            kind: ObservationKind.Spo2,
            valueNumeric: '88',
            unit: '%',
            effectiveTime: ANCHOR,
          }),
        ],
      }),
    );

    expect(watchList.length).toBeGreaterThan(1);
    const scores = watchList.map((w) => w.priorityScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});
