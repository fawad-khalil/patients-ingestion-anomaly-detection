import { detectAdherenceAnomalies } from '../../src/anomalies/detectors/adherence.detector';
import { MedicationSchedule } from '../../src/reference/entities/medication-schedule.entity';
import { MedicationEvent } from '../../src/reference/entities/medication-event.entity';
import { CaptureMethod } from '../../src/timeline/entities/observation.entity';

const PATIENT_ID = 'p1';
const WINDOW_START = new Date('2026-04-09T00:00:00.000Z');
const WINDOW_END = new Date('2026-04-10T00:00:00.000Z');
let seq = 0;

function schedule(overrides: Partial<MedicationSchedule>): MedicationSchedule {
  seq += 1;
  return {
    id: `sched${seq}`,
    patientId: PATIENT_ID,
    patient: undefined,
    dose: null,
    frequency: null,
    scheduledTimes: ['08:00'],
    isPrn: false,
    indication: null,
    prescriber: null,
    startDate: null,
    raw: null,
    createdAt: new Date(),
    ...overrides,
  } as MedicationSchedule;
}

function event(overrides: Partial<MedicationEvent>): MedicationEvent {
  seq += 1;
  return {
    id: `evt${seq}`,
    patientId: PATIENT_ID,
    patient: undefined,
    scheduleId: null,
    schedule: null,
    dose: null,
    quantity: null,
    source: 'manual',
    captureMethod: CaptureMethod.SelfReported,
    dedupeKey: `dedupe${seq}`,
    raw: {},
    createdAt: new Date(),
    ...overrides,
  } as MedicationEvent;
}

describe('detectAdherenceAnomalies', () => {
  it('flags a missed dose as high severity', () => {
    const s = schedule({ name: 'Atorvastatin', indication: 'Cholesterol' });
    const anomalies = detectAdherenceAnomalies(
      [s],
      [], // no matching events at all -> missed
      WINDOW_START,
      WINDOW_END,
    );
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].severity).toBe('high');
    expect(anomalies[0].title).toContain('dose missed');
    expect(anomalies[0].evidence.indication).toBe('Cholesterol');
  });

  it('flags a delayed-only dose as moderate severity', () => {
    const s = schedule({ name: 'Amlodipine', indication: 'Hypertension' });
    const e = event({
      scheduleId: s.id,
      medicationName: 'Amlodipine',
      effectiveTime: new Date('2026-04-09T11:45:00.000Z'),
    });
    const anomalies = detectAdherenceAnomalies(
      [s],
      [e],
      WINDOW_START,
      WINDOW_END,
    );
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].severity).toBe('moderate');
    expect(anomalies[0].title).toContain('dose delayed');
    expect(anomalies[0].evidence.indication).toBe('Hypertension');
  });

  it('emits no anomaly for a fully on-time schedule', () => {
    const s = schedule({ name: 'Metformin' });
    const e = event({
      scheduleId: s.id,
      medicationName: 'Metformin',
      effectiveTime: new Date('2026-04-09T08:05:00.000Z'),
    });
    const anomalies = detectAdherenceAnomalies(
      [s],
      [e],
      WINDOW_START,
      WINDOW_END,
    );
    expect(anomalies).toHaveLength(0);
  });

  it('excludes PRN schedules entirely', () => {
    const s = schedule({ name: 'Salbutamol', isPrn: true, scheduledTimes: [] });
    const anomalies = detectAdherenceAnomalies(
      [s],
      [],
      WINDOW_START,
      WINDOW_END,
    );
    expect(anomalies).toHaveLength(0);
  });

  it('sets corroborationCount to the number of delayed+missed notes', () => {
    const s = schedule({
      name: 'Metformin',
      scheduledTimes: ['08:00', '20:00'],
    });
    // 04-08 both missed, 04-09 08:00 delayed, 04-09 20:00 on time.
    const e = event({
      scheduleId: s.id,
      medicationName: 'Metformin',
      effectiveTime: new Date('2026-04-09T09:00:00.000Z'),
    });
    const e2 = event({
      scheduleId: s.id,
      medicationName: 'Metformin',
      effectiveTime: new Date('2026-04-09T20:05:00.000Z'),
    });
    const anomalies = detectAdherenceAnomalies(
      [s],
      [e, e2],
      new Date('2026-04-08T00:00:00.000Z'),
      WINDOW_END,
    );
    expect(anomalies).toHaveLength(1);
    // 2 missed (04-08) + 1 delayed (04-09 08:00) = 3
    expect(anomalies[0].corroborationCount).toBe(3);
  });
});
