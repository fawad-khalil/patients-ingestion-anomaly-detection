import { readFileSync } from 'fs';
import { join } from 'path';
import {
  AppleHealthAdapter,
  parseAppleHealthXml,
} from '../../src/ingestion/adapters/apple-health.adapter';
import { ObservationKind } from '../../src/timeline/entities/observation.entity';

const xml = readFileSync(join(__dirname, '../../data/wearable_export.xml'), 'utf-8');

describe('parseAppleHealthXml', () => {
  const parsed = parseAppleHealthXml(xml);
  const byKind = (kind: ObservationKind) =>
    parsed.records.filter((r) => r.kind === kind);

  it('produces the expected per-kind counts (pre-dedup; M1 drop already applied)', () => {
    expect(byKind(ObservationKind.HeartRate)).toHaveLength(509);
    expect(byKind(ObservationKind.Spo2)).toHaveLength(62);
    expect(byKind(ObservationKind.Steps)).toHaveLength(32);
    expect(byKind(ObservationKind.Hrv)).toHaveLength(7);
    expect(byKind(ObservationKind.Sleep)).toHaveLength(10);
    expect(parsed.records).toHaveLength(620);
  });

  it('parses both 10:15:22 HR occurrences (dedup happens at ingest, not parse)', () => {
    const matches = byKind(ObservationKind.HeartRate).filter(
      (r) => r.effectiveTime.toISOString() === '2026-04-08T07:15:22.000Z',
    );
    expect(matches).toHaveLength(2);
    expect(matches.every((r) => r.valueNumeric === 84)).toBe(true);
  });

  it('ingests the out-of-order trailing block, including the late 20:30 HR', () => {
    const late = byKind(ObservationKind.HeartRate).find(
      (r) => r.effectiveTime.toISOString() === '2026-04-09T17:30:14.000Z',
    );
    expect(late).toBeDefined();
    expect(late?.valueNumeric).toBe(94);
  });

  it('drops the empty SpO2 record with a warning instead of coercing to 0', () => {
    const emptyStillPresent = byKind(ObservationKind.Spo2).some(
      (r) => r.effectiveTime.toISOString() === '2026-04-09T18:00:08.000Z',
    );
    expect(emptyStillPresent).toBe(false);
    expect(parsed.drops).toHaveLength(1);
    expect(parsed.drops[0].reason).toMatch(/empty/i);
    expect(parsed.warnings.some((w) => /empty/i.test(w))).toBe(true);
  });

  it('stores SpO2 as a percent (94-98), never a fraction or 0', () => {
    const spo2 = byKind(ObservationKind.Spo2);
    for (const r of spo2) {
      expect(r.valueNumeric).toBeGreaterThanOrEqual(94);
      expect(r.valueNumeric).toBeLessThanOrEqual(98);
      expect(r.unit).toBe('%');
    }
  });

  it('attributes the Fitbit HR/SpO2 records to source=fitbit with their own device', () => {
    const fitbitHr = byKind(ObservationKind.HeartRate).find(
      (r) => r.source === 'fitbit',
    );
    expect(fitbitHr).toBeDefined();
    expect(fitbitHr?.sourceDevice).toBe('Fitbit Sense 2');
    expect(fitbitHr?.valueNumeric).toBe(91);

    const fitbitSpo2 = byKind(ObservationKind.Spo2).find(
      (r) => r.source === 'fitbit',
    );
    expect(fitbitSpo2?.valueNumeric).toBe(97);
  });

  it('flags the iPhone step aggregate as overlapping but keeps it, and leaves Watch buckets unflagged', () => {
    const steps = byKind(ObservationKind.Steps);
    const iphoneBucket = steps.find((r) => r.source === 'iphone');
    expect(iphoneBucket).toBeDefined();
    expect(iphoneBucket?.valueNumeric).toBe(1850);
    expect(iphoneBucket?.qualityFlags).toEqual({ overlapping: true });

    const watchBuckets = steps.filter((r) => r.source === 'apple_health');
    expect(watchBuckets).toHaveLength(31);
    expect(watchBuckets.every((r) => r.qualityFlags === null)).toBe(true);
  });

  it('produces 5 staged sleep intervals for each of the two nights', () => {
    const sleep = byKind(ObservationKind.Sleep);
    const startDateOf = (r: (typeof sleep)[number]) =>
      (r.raw as { startDate: string }).startDate;
    const night1 = sleep.filter((r) => startDateOf(r).startsWith('2026-04-08'));
    const night2 = sleep.filter((r) => startDateOf(r).startsWith('2026-04-09'));
    expect(night1).toHaveLength(5);
    expect(night2).toHaveLength(5);

    const stages = sleep.map((r) => (r.raw as { stage: string }).stage);
    expect(new Set(stages)).toEqual(new Set(['core', 'deep', 'rem', 'awake']));
  });

  it('retains HR motion context in raw', () => {
    const hr = byKind(ObservationKind.HeartRate)[0];
    expect((hr.raw as { motionContext: string }).motionContext).toBe('0');
  });
});

describe('AppleHealthAdapter.ingest', () => {
  function fakePatientsService() {
    return { getByInternalId: jest.fn(async () => ({ id: 'patient-1' })) };
  }

  function fakeObservationRepo() {
    const rows = new Map<string, unknown>();
    return {
      rows,
      upsert: jest.fn(async (entity: { dedupeKey: string }) => {
        rows.set(entity.dedupeKey, entity);
        return { identifiers: [], generatedMaps: [], raw: [] };
      }),
    };
  }

  it('collapses the duplicate HR to a single persisted row and reports counts/drops', async () => {
    const patients = fakePatientsService();
    const repo = fakeObservationRepo();
    const adapter = new AppleHealthAdapter(patients as never, repo as never);

    const report = await adapter.ingest(xml);

    expect(patients.getByInternalId).toHaveBeenCalledWith('VTR-00471');
    expect(report.received).toBe(620);
    expect(report.duplicates).toBe(1);
    expect(report.persisted).toBe(619);
    expect(repo.rows.size).toBe(619);
    expect(report.drops).toHaveLength(1);
    expect(report.warnings.some((w) => /empty/i.test(w))).toBe(true);

    const dupeRows = [...repo.rows.values()].filter(
      (row) =>
        (row as { kind: string; effectiveTime: Date }).kind === 'heart_rate' &&
        (row as { effectiveTime: Date }).effectiveTime.toISOString() ===
          '2026-04-08T07:15:22.000Z',
    );
    expect(dupeRows).toHaveLength(1);
  });
});
