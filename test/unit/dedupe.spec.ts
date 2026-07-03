import { dedupeKey } from '../../src/ingestion/normalizers/dedupe';

describe('dedupeKey', () => {
  const time = new Date('2026-04-08T07:45:00.000Z');

  it('collapses two null-device readings to the same key', () => {
    expect(dedupeKey('heart_rate', time, 'manual', null)).toBe(
      dedupeKey('heart_rate', time, 'manual', null),
    );
  });

  it('is distinct for a null vs a named device on the same source', () => {
    expect(dedupeKey('heart_rate', time, 'apple_health', null)).not.toBe(
      dedupeKey('heart_rate', time, 'apple_health', 'watch'),
    );
  });

  it('is distinct for different kinds at the same time/source/device', () => {
    expect(dedupeKey('heart_rate', time, 'fitbit', 'watch')).not.toBe(
      dedupeKey('spo2', time, 'fitbit', 'watch'),
    );
  });

  it('is distinct for different devices on the same source', () => {
    expect(dedupeKey('steps', time, 'apple_health', 'iphone')).not.toBe(
      dedupeKey('steps', time, 'apple_health', 'watch'),
    );
  });
});
