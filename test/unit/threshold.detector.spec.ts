import { detectThresholdAnomalies } from '../../src/anomalies/detectors/threshold.detector';
import {
  CaptureMethod,
  Observation,
  ObservationKind,
} from '../../src/timeline/entities/observation.entity';

const PATIENT_ID = 'p1';
const WINDOW_START = new Date('2026-04-08T00:00:00.000Z');
const WINDOW_END = new Date('2026-04-10T00:00:00.000Z');
let seq = 0;

function observation(overrides: Partial<Observation>): Observation {
  seq += 1;
  return {
    id: `obs${seq}`,
    patientId: PATIENT_ID,
    patient: undefined,
    valueSecondary: null,
    unit: '',
    source: 'wearable',
    sourceDevice: null,
    captureMethod: CaptureMethod.Wearable,
    raw: {},
    dedupeKey: `dedupe${seq}`,
    qualityFlags: null,
    createdAt: new Date(),
    effectiveTime: new Date('2026-04-09T12:00:00.000Z'),
    ...overrides,
  } as Observation;
}

function bp(systolic: number, diastolic: number, time: Date): Observation {
  return observation({
    kind: ObservationKind.BloodPressure,
    valueNumeric: String(systolic),
    valueSecondary: String(diastolic),
    unit: 'mmHg',
    effectiveTime: time,
  });
}

function glucose(value: number, time: Date, context?: string): Observation {
  return observation({
    kind: ObservationKind.BloodGlucose,
    valueNumeric: String(value),
    unit: 'mg/dL',
    effectiveTime: time,
    raw: context ? { context } : {},
  });
}

function spo2(value: number, time: Date): Observation {
  return observation({
    kind: ObservationKind.Spo2,
    valueNumeric: String(value),
    unit: '%',
    effectiveTime: time,
  });
}

function hr(value: number, time: Date): Observation {
  return observation({
    kind: ObservationKind.HeartRate,
    valueNumeric: String(value),
    unit: 'bpm',
    effectiveTime: time,
  });
}

function detect(observations: Observation[]) {
  return detectThresholdAnomalies(
    observations,
    PATIENT_ID,
    WINDOW_START,
    WINDOW_END,
  );
}

describe('detectThresholdAnomalies — blood pressure', () => {
  it('picks the worst-severity, most-recent reading as representative', () => {
    const readings = [
      bp(148, 80, new Date('2026-04-09T10:00:00.000Z')), // high
      bp(171, 101, new Date('2026-04-09T19:00:00.000Z')), // critical, most recent
      bp(162, 80, new Date('2026-04-09T15:00:00.000Z')), // critical, older
    ];
    const [anomaly] = detect(readings);
    expect(anomaly.severity).toBe('critical');
    expect(anomaly.title).toBe('Blood pressure critical: 171/101 mmHg');
    expect(anomaly.corroborationCount).toBe(3); // all three readings breach some tier
    expect(anomaly.effectiveTime).toEqual(new Date('2026-04-09T19:00:00.000Z'));
  });

  it('emits no anomaly when every reading is within target', () => {
    const readings = [bp(120, 80, new Date('2026-04-09T10:00:00.000Z'))];
    expect(detect(readings)).toHaveLength(0);
  });
});

describe('detectThresholdAnomalies — glucose', () => {
  it('evaluates fasting and post-meal readings against separate bands', () => {
    const readings = [
      glucose(182, new Date('2026-04-09T07:00:00.000Z'), 'morning_fasting'),
      glucose(231, new Date('2026-04-09T13:00:00.000Z')), // no context -> conservative post_meal default
    ];
    const anomalies = detect(readings);
    expect(anomalies).toHaveLength(2);

    const fasting = anomalies.find((a) => a.title.startsWith('Fasting'));
    expect(fasting?.title).toBe('Fasting glucose above target: 182 mg/dL');
    expect(fasting?.severity).toBe('high');

    const postMeal = anomalies.find((a) => a.title.startsWith('Post-meal'));
    expect(postMeal?.title).toBe('Post-meal glucose above target: 231 mg/dL');
    expect(postMeal?.severity).toBe('moderate');
  });
});

describe('detectThresholdAnomalies — SpO2', () => {
  it('flags 94% as moderate, not critical, given the asthma-weighted bands', () => {
    const [anomaly] = detect([spo2(94, new Date('2026-04-09T12:00:00.000Z'))]);
    expect(anomaly.severity).toBe('moderate');
  });

  it('emits no anomaly for normal readings', () => {
    expect(
      detect([spo2(98, new Date('2026-04-09T12:00:00.000Z'))]),
    ).toHaveLength(0);
  });
});

describe('detectThresholdAnomalies — heart rate spikes', () => {
  it('flags a cluster of >=3 readings >=100bpm within a trailing 60-minute window', () => {
    const readings = [
      hr(105, new Date('2026-04-09T18:30:00.000Z')),
      hr(110, new Date('2026-04-09T18:45:00.000Z')),
      hr(112, new Date('2026-04-09T19:00:00.000Z')),
    ];
    const [anomaly] = detect(readings);
    expect(anomaly.category).toBe('threshold');
    expect(anomaly.kind).toBe(ObservationKind.HeartRate);
    expect(anomaly.corroborationCount).toBe(3);
    expect(anomaly.evidence.peakValue).toBe('112');
  });

  it('does not flag a lone spike', () => {
    const readings = [hr(105, new Date('2026-04-09T18:30:00.000Z'))];
    expect(
      detect(readings).filter((a) => a.kind === ObservationKind.HeartRate),
    ).toHaveLength(0);
  });

  it('does not flag spikes separated by more than 60 minutes', () => {
    const readings = [
      hr(105, new Date('2026-04-09T16:00:00.000Z')),
      hr(110, new Date('2026-04-09T18:00:00.000Z')),
      hr(112, new Date('2026-04-09T20:00:00.000Z')),
    ];
    expect(
      detect(readings).filter((a) => a.kind === ObservationKind.HeartRate),
    ).toHaveLength(0);
  });
});

describe('detectThresholdAnomalies — window filtering', () => {
  it('excludes breaching readings outside the window', () => {
    const readings = [bp(171, 101, new Date('2026-04-01T00:00:00.000Z'))];
    expect(detect(readings)).toHaveLength(0);
  });
});
