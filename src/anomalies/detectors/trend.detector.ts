import {
  Observation,
  ObservationKind,
} from '../../timeline/entities/observation.entity';
import {
  Severity,
  classify,
  classifyBpSystolic,
  resolveThresholds,
} from '../thresholds';
import { DetectedAnomaly } from '../types';

export interface TrendPoint {
  value: number;
  time: Date;
  observationId: string;
}

export interface TrendConfig {
  /** Minimum number of points a qualifying run must contain. */
  minRunLength: number;
  /** Tolerated reversals within the run (a noisy single-point blip). */
  maxViolations: number;
  /** Minimum |Pearson r| over the run's (index, value) pairs. */
  minCorrelation: number;
  /** Minimum |netChange| over the run — a clinically meaningful magnitude, not just a statistically clean line. */
  minNetChange: number;
  /** Minimum time span the run must cover. */
  minSpanHours: number;
}

export interface TrendResult {
  direction: 'rising' | 'falling';
  run: TrendPoint[];
  violations: number;
  correlation: number;
  netChange: number;
  startTime: Date;
  endTime: Date;
}

function pearsonCorrelation(values: number[]): number {
  const n = values.length;
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((sum, v) => sum + v, 0) / n;

  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - meanX;
    const dy = values[i] - meanY;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

/** Violations = steps whose sign disagrees with `direction`; zero-delta steps never count. */
function countViolations(values: number[], direction: 1 | -1): number {
  let violations = 0;
  for (let i = 1; i < values.length; i += 1) {
    const delta = values[i] - values[i - 1];
    if (delta === 0) continue;
    const sign = delta > 0 ? 1 : -1;
    if (sign !== direction) violations += 1;
  }
  return violations;
}

/**
 * Two-stage "monotonic run + slope" trend detection: first find the longest
 * contiguous sub-range whose reversals stay within `maxViolations` (tolerates
 * one noisy point without losing the whole run), then validate that run's
 * magnitude, time span, and linear correlation. Returns `null` if no
 * qualifying, validated run exists. O(n^2) sub-range enumeration — fine at
 * the handful-of-points-per-window scale this operates on.
 */
export function detectTrend(
  points: TrendPoint[],
  config: TrendConfig,
): TrendResult | null {
  const sorted = [...points].sort(
    (a, b) => a.time.getTime() - b.time.getTime(),
  );
  if (sorted.length < config.minRunLength) return null;

  let best: {
    start: number;
    end: number;
    direction: 1 | -1;
    violations: number;
  } | null = null;

  for (let start = 0; start < sorted.length; start += 1) {
    for (
      let end = start + config.minRunLength - 1;
      end < sorted.length;
      end += 1
    ) {
      const slice = sorted.slice(start, end + 1);
      const netChange = slice[slice.length - 1].value - slice[0].value;
      if (netChange === 0) continue; // no direction, not a candidate

      const direction: 1 | -1 = netChange > 0 ? 1 : -1;
      const violations = countViolations(
        slice.map((p) => p.value),
        direction,
      );
      if (violations > config.maxViolations) continue;

      const length = end - start + 1;
      const bestLength = best ? best.end - best.start + 1 : -1;
      if (!best || length > bestLength) {
        best = { start, end, direction, violations };
      } else if (length === bestLength) {
        const bestNet = sorted[best.end].value - sorted[best.start].value;
        if (Math.abs(netChange) > Math.abs(bestNet)) {
          best = { start, end, direction, violations };
        }
      }
    }
  }

  if (!best) return null;

  const run = sorted.slice(best.start, best.end + 1);
  const netChange = run[run.length - 1].value - run[0].value;
  const startTime = run[0].time;
  const endTime = run[run.length - 1].time;
  const spanHours = (endTime.getTime() - startTime.getTime()) / 3_600_000;

  if (Math.abs(netChange) < config.minNetChange) return null;
  if (spanHours < config.minSpanHours) return null;

  const correlation = pearsonCorrelation(run.map((p) => p.value));
  if (Math.abs(correlation) < config.minCorrelation) return null;

  return {
    direction: best.direction === 1 ? 'rising' : 'falling',
    run,
    violations: best.violations,
    correlation,
    netChange,
    startTime,
    endTime,
  };
}

const DEFAULTS: Omit<TrendConfig, 'minNetChange'> = {
  minRunLength: 4,
  maxViolations: 1,
  minCorrelation: 0.7,
  minSpanHours: 1,
};

/** Kind-specific magnitude gates — the clinically meaningful net change per vital. */
export const TREND_CONFIGS: Partial<Record<ObservationKind, TrendConfig>> = {
  [ObservationKind.BloodPressure]: { ...DEFAULTS, minNetChange: 10 },
  [ObservationKind.HeartRate]: { ...DEFAULTS, minNetChange: 15 },
  [ObservationKind.Hrv]: { ...DEFAULTS, minNetChange: 15 },
};

/** Buckets same-kind observations into 2h mean buckets within the window so dense wearable sampling doesn't dominate the regression, then runs `detectTrend`. */
export function buildTrendSeries(
  observations: Observation[],
  kind: ObservationKind,
  windowStart: Date,
  windowEnd: Date,
  valueOf: (o: Observation) => number | null,
): TrendPoint[] {
  const inWindow = observations.filter(
    (o) =>
      o.kind === kind &&
      o.effectiveTime >= windowStart &&
      o.effectiveTime <= windowEnd,
  );
  const bucketMs = 2 * 60 * 60 * 1000;
  const buckets = new Map<
    number,
    { sum: number; count: number; lastId: string; time: Date }
  >();

  for (const o of inWindow) {
    const value = valueOf(o);
    if (value === null) continue;
    const bucketKey = Math.floor(o.effectiveTime.getTime() / bucketMs);
    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.sum += value;
      existing.count += 1;
      if (o.effectiveTime > existing.time) {
        existing.time = o.effectiveTime;
        existing.lastId = o.id;
      }
    } else {
      buckets.set(bucketKey, {
        sum: value,
        count: 1,
        lastId: o.id,
        time: o.effectiveTime,
      });
    }
  }

  return [...buckets.values()]
    .sort((a, b) => a.time.getTime() - b.time.getTime())
    .map((b) => ({
      value: b.sum / b.count,
      time: b.time,
      observationId: b.lastId,
    }));
}

const KIND_LABEL: Partial<Record<ObservationKind, string>> = {
  [ObservationKind.BloodPressure]: 'BP systolic',
  [ObservationKind.HeartRate]: 'Resting heart rate',
  [ObservationKind.Hrv]: 'HRV',
};
const KIND_UNIT: Partial<Record<ObservationKind, string>> = {
  [ObservationKind.BloodPressure]: 'mmHg',
  [ObservationKind.HeartRate]: 'bpm',
  [ObservationKind.Hrv]: 'ms',
};

/** HRV has no absolute clinical band in the brief — a documented percent-decline heuristic stands in for `resolveThresholds`. */
function hrvSeverity(result: TrendResult): Severity {
  const percentDecline = -result.netChange / result.run[0].value;
  if (percentDecline >= 0.5) return 'high';
  if (percentDecline >= 0.25) return 'moderate';
  return 'info';
}

/** BP is a two-valued kind not covered by `resolveThresholds`' single-value dispatch (see threshold.detector.ts) — its trend severity uses the dedicated systolic classifier directly. */
function trendSeverity(
  patientId: string,
  kind: ObservationKind,
  endpoint: number,
  result: TrendResult,
): Severity {
  if (kind === ObservationKind.Hrv) return hrvSeverity(result);
  if (kind === ObservationKind.BloodPressure) {
    return classifyBpSystolic(endpoint) ?? 'moderate';
  }
  const bands = resolveThresholds(patientId, kind)?.bands ?? [];
  return classify(endpoint, bands) ?? 'moderate';
}

export function trendToAnomaly(
  patientId: string,
  kind: ObservationKind,
  result: TrendResult,
): DetectedAnomaly {
  const label = KIND_LABEL[kind] ?? kind;
  const unit = KIND_UNIT[kind] ?? '';
  const endpoint = result.run[result.run.length - 1].value;
  const severity = trendSeverity(patientId, kind, endpoint, result);

  return {
    category: 'trend',
    kind,
    severity,
    title: `${label} ${result.direction}: ${result.run[0].value}${unit} → ${endpoint}${unit} over ${Math.round(
      (result.endTime.getTime() - result.startTime.getTime()) / 3_600_000,
    )}h`,
    description: `${label} ${result.direction} from ${result.run[0].value}${unit} (${result.startTime.toISOString()}) to ${endpoint}${unit} (${result.endTime.toISOString()}), ${result.run.length} points, r=${result.correlation.toFixed(2)}.`,
    effectiveTime: result.endTime,
    relatedObservationIds: result.run.map((p) => p.observationId),
    evidence: {
      direction: result.direction,
      startValue: result.run[0].value,
      endValue: endpoint,
      startTime: result.startTime,
      endTime: result.endTime,
      correlation: result.correlation,
    },
    corroborationCount: result.run.length,
  };
}
