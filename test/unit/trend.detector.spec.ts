import {
  TrendConfig,
  TrendPoint,
  detectTrend,
} from '../../src/anomalies/detectors/trend.detector';

const BASE = new Date('2026-04-08T00:00:00.000Z');

/** One point per hour, starting at BASE. */
function hourlyPoints(values: number[]): TrendPoint[] {
  return values.map((value, i) => ({
    value,
    time: new Date(BASE.getTime() + i * 60 * 60 * 1000),
    observationId: `o${i}`,
  }));
}

const CONFIG: TrendConfig = {
  minRunLength: 4,
  maxViolations: 1,
  minCorrelation: 0.7,
  minNetChange: 5,
  minSpanHours: 1,
};

describe('detectTrend', () => {
  it('flags a clean ascending series with zero violations', () => {
    const result = detectTrend(hourlyPoints([60, 64, 68, 74, 80, 88]), CONFIG);
    expect(result).not.toBeNull();
    expect(result?.direction).toBe('rising');
    expect(result?.violations).toBe(0);
    expect(result?.run).toHaveLength(6);
  });

  it('flags the HRV series as falling, excluding the leading noisy point', () => {
    // 72, 75, 55, 63, 32, 28, 25 — real HRV (SDNN) numbers from the dataset.
    const result = detectTrend(hourlyPoints([72, 75, 55, 63, 32, 28, 25]), {
      ...CONFIG,
      minNetChange: 15,
    });
    expect(result).not.toBeNull();
    expect(result?.direction).toBe('falling');
    expect(result?.violations).toBe(1);
    // The leading 72 is excluded — the flagged run starts at 75.
    expect(result?.run[0].value).toBe(75);
    expect(result?.run).toHaveLength(6);
  });

  it('flags the BP systolic series as rising', () => {
    // 142, 134, 148, 162, 171 — real BP systolic readings from the dataset.
    const result = detectTrend(hourlyPoints([142, 134, 148, 162, 171]), {
      ...CONFIG,
      minNetChange: 10,
    });
    expect(result).not.toBeNull();
    expect(result?.direction).toBe('rising');
    expect(result?.violations).toBe(1);
    expect(result?.run).toHaveLength(5);
  });

  it('does not flag a flat/noisy series', () => {
    const result = detectTrend(
      hourlyPoints([70, 71, 69, 72, 68, 71, 70]),
      CONFIG,
    );
    expect(result).toBeNull();
  });

  it('does not flag a monotonic series whose magnitude is below the clinical gate', () => {
    const result = detectTrend(hourlyPoints([100, 101, 102, 103]), CONFIG);
    expect(result).toBeNull();
  });

  it('does not flag a sawtooth series (no run stays within the correlation/violation budget)', () => {
    const result = detectTrend(hourlyPoints([50, 70, 50, 70, 50, 70]), CONFIG);
    expect(result).toBeNull();
  });

  it('returns null when there are fewer points than minRunLength', () => {
    const result = detectTrend(hourlyPoints([100, 105]), CONFIG);
    expect(result).toBeNull();
  });
});
