import {
  buildAdherenceForSchedule,
  buildMedicationAdherence,
} from '../../src/reference/medication-adherence';
import { MedicationSchedule } from '../../src/reference/entities/medication-schedule.entity';
import { MedicationEvent } from '../../src/reference/entities/medication-event.entity';
import { CaptureMethod } from '../../src/timeline/entities/observation.entity';

const PATIENT_ID = 'p1';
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

function event(scheduleId: string, effectiveTime: Date): MedicationEvent {
  seq += 1;
  return {
    id: `evt${seq}`,
    patientId: PATIENT_ID,
    scheduleId,
    schedule: null,
    medicationName: 'x',
    dose: null,
    effectiveTime,
    quantity: null,
    source: 'manual',
    captureMethod: CaptureMethod.SelfReported,
    dedupeKey: `dedupe${seq}`,
    raw: {},
    createdAt: new Date(),
  } as MedicationEvent;
}

const WINDOW_START = new Date('2026-04-09T00:00:00.000Z');
const WINDOW_END = new Date('2026-04-10T00:00:00.000Z');

describe('buildAdherenceForSchedule', () => {
  it('counts an on-time dose (0 min diff) as taken, with no delayed entry', () => {
    const s = schedule({ name: 'Metformin' });
    const e = event(s.id, new Date('2026-04-09T08:00:00.000Z'));
    const result = buildAdherenceForSchedule(s, [e], WINDOW_START, WINDOW_END);
    expect(result.expectedDoses).toBe(1);
    expect(result.takenDoses).toBe(1);
    expect(result.delayed).toEqual([]);
    expect(result.missed).toEqual([]);
  });

  it('counts a dose within the 30-minute tolerance as taken, not delayed', () => {
    const s = schedule({ name: 'Metformin' });
    const e = event(s.id, new Date('2026-04-09T08:25:00.000Z'));
    const result = buildAdherenceForSchedule(s, [e], WINDOW_START, WINDOW_END);
    expect(result.takenDoses).toBe(1);
    expect(result.delayed).toEqual([]);
  });

  it('flags a dose beyond tolerance as delayed with the exact evidence string format', () => {
    const s = schedule({ name: 'Amlodipine' });
    const e = event(s.id, new Date('2026-04-09T11:45:00.000Z'));
    const result = buildAdherenceForSchedule(s, [e], WINDOW_START, WINDOW_END);
    expect(result.takenDoses).toBe(1);
    expect(result.delayed).toEqual(['2026-04-09 dose taken 11:45 vs 08:00']);
  });

  it('flags a day with no matching event as missed', () => {
    const s = schedule({ name: 'Atorvastatin', scheduledTimes: ['22:00'] });
    const result = buildAdherenceForSchedule(s, [], WINDOW_START, WINDOW_END);
    expect(result.expectedDoses).toBe(1);
    expect(result.takenDoses).toBe(0);
    expect(result.missed).toEqual(['2026-04-09 dose missed (expected 22:00)']);
  });

  it('counts 4 expected doses for a twice-daily schedule over a two-day window', () => {
    const s = schedule({
      name: 'Metformin',
      scheduledTimes: ['08:00', '20:00'],
    });
    const result = buildAdherenceForSchedule(
      s,
      [],
      new Date('2026-04-08T00:00:00.000Z'),
      WINDOW_END,
    );
    expect(result.expectedDoses).toBe(4);
  });

  it('excludes a scheduled candidate that falls outside the window boundary', () => {
    const s = schedule({ name: 'Atorvastatin', scheduledTimes: ['22:00'] });
    // Window ends before the scheduled time on the last day -> that candidate is dropped.
    const result = buildAdherenceForSchedule(
      s,
      [],
      WINDOW_START,
      new Date('2026-04-09T20:00:00.000Z'),
    );
    expect(result.expectedDoses).toBe(0);
  });
});

describe('buildMedicationAdherence', () => {
  it('excludes PRN schedules from perMedication', () => {
    const nonPrn = schedule({ name: 'Metformin' });
    const prn = schedule({
      name: 'Salbutamol',
      isPrn: true,
      scheduledTimes: [],
    });
    const result = buildMedicationAdherence(
      [nonPrn, prn],
      [],
      WINDOW_START,
      WINDOW_END,
    );
    expect(result.perMedication.map((m) => m.name)).toEqual(['Metformin']);
  });

  it('always reports the 48-hour window', () => {
    const result = buildMedicationAdherence([], [], WINDOW_START, WINDOW_END);
    expect(result.windowHours).toBe(48);
  });
});
