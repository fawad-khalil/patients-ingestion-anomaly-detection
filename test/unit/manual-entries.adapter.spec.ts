import { readFileSync } from 'fs';
import { join } from 'path';
import {
  matchMedicationToSchedule,
  parseManualEntries,
  splitMedicationString,
} from '../../src/ingestion/adapters/manual-entries.adapter';

describe('parseManualEntries', () => {
  const parsed = parseManualEntries(
    JSON.parse(
      readFileSync(join(__dirname, '../../manual_entries.json'), 'utf-8'),
    ),
  );

  it('anchors on the internal patient id', () => {
    expect(parsed.patientInternalId).toBe('VTR-00471');
  });

  it('produces 5 blood pressure, 4 glucose, 3 symptom, and 10 medication rows', () => {
    expect(parsed.bloodPressure).toHaveLength(5);
    expect(parsed.bloodGlucose).toHaveLength(4);
    expect(parsed.symptoms).toHaveLength(3);
    // 3 (ME-003) + 1 (ME-006) + 1 (ME-007) + 3 (ME-011) + 1 (ME-017) + 1 (ME-018 inhaler)
    expect(parsed.medicationCandidates).toHaveLength(10);
  });

  it('converts ME-012 glucose from mmol/L to ~231 mg/dL', () => {
    const me012 = parsed.bloodGlucose.find(
      (v) => (v.raw as { id: string }).id === 'ME-012',
    );
    expect(me012?.valueMgDl).toBeCloseTo(231, 0);
    expect(me012?.tzAmbiguous).toBe(false);
  });

  it('resolves ME-015 BP via the bare systolic/diastolic alias', () => {
    const me015 = parsed.bloodPressure.find(
      (v) => (v.raw as { id: string }).id === 'ME-015',
    );
    expect(me015?.systolic).toBe(171);
    expect(me015?.diastolic).toBe(101);
    expect(me015?.tzAmbiguous).toBe(true);
  });

  it('flags every Z-labeled timestamp as tzAmbiguous except ME-012', () => {
    const all = [
      ...parsed.bloodPressure,
      ...parsed.bloodGlucose,
      ...parsed.symptoms,
      ...parsed.medicationCandidates,
    ];
    const nonAmbiguous = all.filter((v) => !v.tzAmbiguous);
    expect(nonAmbiguous).toHaveLength(1);
    expect((nonAmbiguous[0].raw as { id: string }).id).toBe('ME-012');
  });

  it('captures symptom severity and notes, including the ME-015 ER note on the BP entry', () => {
    const dizziness = parsed.symptoms.find((s) => s.symptom === 'dizziness');
    expect(dizziness?.severity).toBe(6);
    expect(dizziness?.notes).toBe('Started around 3pm, getting worse');

    const me015 = parsed.bloodPressure.find(
      (v) => (v.raw as { id: string }).id === 'ME-015',
    );
    expect((me015?.raw as { notes: string }).notes).toBe(
      'Still dizzy. Should I go to ER?',
    );
  });

  it('expands the inhaler_use entry into a PRN medication candidate', () => {
    const inhaler = parsed.medicationCandidates.find(
      (m) => (m.raw as { id: string }).id === 'ME-018',
    );
    expect(inhaler?.medicationName).toBe('Salbutamol');
    expect(inhaler?.dose).toBeNull();
    expect(inhaler?.quantity).toBe(2);
  });
});

describe('splitMedicationString', () => {
  it('splits a "Name Dose" string', () => {
    expect(splitMedicationString('Amlodipine 10mg')).toEqual({
      name: 'Amlodipine',
      dose: '10mg',
    });
  });

  it('falls back to a null dose when no unit is found', () => {
    expect(splitMedicationString('Salbutamol')).toEqual({
      name: 'Salbutamol',
      dose: null,
    });
  });
});

describe('matchMedicationToSchedule', () => {
  const schedules = [
    { id: 'amlodipine', name: 'Amlodipine', dose: '10mg' },
    { id: 'salbutamol', name: 'Salbutamol Inhaler', dose: '100mcg/puff' },
  ];

  it('fuzzy-matches a bare medication name to its inhaler schedule', () => {
    const match = matchMedicationToSchedule(
      { name: 'Salbutamol', dose: null },
      schedules,
    );
    expect(match?.id).toBe('salbutamol');
  });

  it('matches on exact name+dose', () => {
    const match = matchMedicationToSchedule(
      { name: 'Amlodipine', dose: '10mg' },
      schedules,
    );
    expect(match?.id).toBe('amlodipine');
  });

  it('returns null rather than inventing a match', () => {
    const match = matchMedicationToSchedule(
      { name: 'Paracetamol', dose: null },
      schedules,
    );
    expect(match).toBeNull();
  });
});
