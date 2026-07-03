import {
  mmolToMgDl,
  resolveBloodPressure,
  spo2FractionToPercent,
} from '../../src/ingestion/normalizers/units';
import { parseToUtc } from '../../src/ingestion/normalizers/time';
import { dedupeKey } from '../../src/ingestion/normalizers/dedupe';
import { AdapterRegistry } from '../../src/ingestion/adapter-registry';
import { IngestionService } from '../../src/ingestion/ingestion.service';
import {
  CanonicalRecord,
  SourceAdapter,
} from '../../src/ingestion/source-adapter.interface';
import {
  CaptureMethod,
  ObservationKind,
} from '../../src/timeline/entities/observation.entity';

describe('unit normalizers', () => {
  it('scales an SpO2 fraction to a percent', () => {
    expect(spo2FractionToPercent(0.97)).toBe(97);
  });

  it('passes an already-percent SpO2 through unchanged', () => {
    expect(spo2FractionToPercent(97)).toBe(97);
  });

  it('converts glucose mmol/L to mg/dL', () => {
    expect(mmolToMgDl(12.8)).toBeCloseTo(231, 0);
  });

  it('resolves systolic aliases identically', () => {
    expect(resolveBloodPressure({ systolic: 120, diastolic: 80 })).toEqual(
      resolveBloodPressure({ systolic_mmhg: 120, diastolic_mmhg: 80 }),
    );
  });
});

describe('time normalizer', () => {
  it('parses Z, +03:00, and +0300 to correct UTC', () => {
    expect(parseToUtc('2026-04-08T07:45:00Z').toISOString()).toBe(
      '2026-04-08T07:45:00.000Z',
    );
    expect(parseToUtc('2026-04-08T07:45:00+03:00').toISOString()).toBe(
      '2026-04-08T04:45:00.000Z',
    );
    expect(parseToUtc('2026-04-08T07:45:00+0300').toISOString()).toBe(
      '2026-04-08T04:45:00.000Z',
    );
  });

  it('throws on an unparseable timestamp', () => {
    expect(() => parseToUtc('not-a-date')).toThrow(
      'Unparseable timestamp: not-a-date',
    );
  });
});

describe('dedupeKey', () => {
  const time = new Date('2026-04-08T07:45:00.000Z');

  it('collapses an exact duplicate to the same key', () => {
    expect(dedupeKey('heart_rate', time, 'fitbit', 'watch')).toBe(
      dedupeKey('heart_rate', time, 'fitbit', 'watch'),
    );
  });

  it('is distinct for different sources', () => {
    expect(dedupeKey('heart_rate', time, 'fitbit', 'watch')).not.toBe(
      dedupeKey('heart_rate', time, 'apple_health', 'watch'),
    );
  });
});

describe('IngestionService', () => {
  function fakeRepo() {
    const rows = new Map<string, unknown>();
    return {
      rows,
      upsert: jest.fn(async (entity: { dedupeKey: string }) => {
        rows.set(entity.dedupeKey, entity);
        return { identifiers: [], generatedMaps: [], raw: [] };
      }),
    };
  }

  it('round-trips a fake adapter, collapsing a duplicate to one row', async () => {
    const record: CanonicalRecord = {
      patientId: 'p1',
      kind: ObservationKind.HeartRate,
      valueNumeric: 72,
      valueSecondary: null,
      unit: 'bpm',
      effectiveTime: new Date('2026-04-08T07:45:00.000Z'),
      source: 'fake',
      sourceDevice: 'watch',
      captureMethod: CaptureMethod.Wearable,
      raw: { hr: 72 },
    };
    const adapter: SourceAdapter = {
      source: 'fake',
      // Same natural key twice → one row after dedup.
      parse: () => [record, { ...record, raw: { hr: 72, dup: true } }],
    };

    const registry = new AdapterRegistry();
    registry.register(adapter);
    const repo = fakeRepo();
    const service = new IngestionService(registry, repo as never);

    const report = await service.ingest('fake', null);

    expect(report.received).toBe(2);
    expect(report.duplicates).toBe(1);
    expect(report.persisted).toBe(1);
    expect(repo.rows.size).toBe(1);
    expect(repo.upsert).toHaveBeenCalledTimes(1);
  });

  it('warns instead of throwing when no adapter is registered', async () => {
    const service = new IngestionService(
      new AdapterRegistry(),
      fakeRepo() as never,
    );
    const report = await service.ingest('missing', null);
    expect(report.persisted).toBe(0);
    expect(report.warnings).toHaveLength(1);
  });
});
