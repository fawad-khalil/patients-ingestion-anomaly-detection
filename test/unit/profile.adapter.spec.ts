import { readFileSync } from 'fs';
import { join } from 'path';
import { parseProfile } from '../../src/ingestion/adapters/profile.adapter';

describe('parseProfile', () => {
  const profile = parseProfile(
    JSON.parse(
      readFileSync(join(__dirname, '../../data/patient_profile.json'), 'utf-8'),
    ),
  );

  it('anchors on the internal patient id', () => {
    expect(profile.patient.internalId).toBe('VTR-00471');
  });

  it('maps all three conditions with ICD-10 codes', () => {
    expect(profile.conditions).toHaveLength(3);
    expect(profile.conditions.map((c) => c.icd10)).toEqual([
      'I10',
      'E11.65',
      'J45.30',
    ]);
  });

  it('parses Metformin "08:00, 20:00" into two scheduled times', () => {
    const metformin = profile.medications.find((m) => m.name === 'Metformin');
    expect(metformin?.scheduledTimes).toEqual(['08:00', '20:00']);
    expect(metformin?.isPrn).toBe(false);
  });

  it('marks Salbutamol (scheduled_time null) as PRN with no scheduled times', () => {
    const salbutamol = profile.medications.find((m) =>
      m.name.startsWith('Salbutamol'),
    );
    expect(salbutamol?.isPrn).toBe(true);
    expect(salbutamol?.scheduledTimes).toEqual([]);
  });

  it('parses all five medication schedules', () => {
    expect(profile.medications).toHaveLength(5);
  });

  it('flags NSAIDs as a severe bronchospasm allergy', () => {
    expect(profile.allergies).toHaveLength(2);
    const nsaid = profile.allergies.find((a) => a.substance === 'NSAIDs');
    expect(nsaid?.severity).toBe('severe');
    expect(nsaid?.reaction).toBe('Bronchospasm');
  });

  it('maps the care team with specialty as role', () => {
    expect(profile.careTeam).toHaveLength(3);
    expect(profile.careTeam[0].role).toBe('Internal Medicine');
  });

  it('seeds the three facility MRNs from the identity map', () => {
    expect(profile.identifiers).toEqual([
      { facility: 'King Abdulaziz University Hospital', mrn: '2016-044891' },
      { facility: 'Saudi German Hospital', mrn: 'SGH-2019-077234' },
      { facility: 'Dr. Soliman Fakeeh Hospital', mrn: 'SFH-2005-031442' },
    ]);
  });
});
