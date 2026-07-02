import { ObservationKind } from '../../timeline/entities/observation.entity';

/** Apple HealthKit record `type` -> canonical observation kind. */
export const RECORD_KIND_MAP: Record<string, ObservationKind> = {
  HKQuantityTypeIdentifierHeartRate: ObservationKind.HeartRate,
  HKQuantityTypeIdentifierOxygenSaturation: ObservationKind.Spo2,
  HKQuantityTypeIdentifierStepCount: ObservationKind.Steps,
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: ObservationKind.Hrv,
  HKCategoryTypeIdentifierSleepAnalysis: ObservationKind.Sleep,
};

/** Quantity kinds carry a numeric `value`; sleep carries a stage string instead. */
export const QUANTITY_KINDS = new Set<ObservationKind>([
  ObservationKind.HeartRate,
  ObservationKind.Spo2,
  ObservationKind.Steps,
  ObservationKind.Hrv,
]);

/** Apple sleep-analysis category value -> normalized stage label. */
export const SLEEP_STAGE_MAP: Record<string, string> = {
  HKCategoryValueSleepAnalysisAsleepCore: 'core',
  HKCategoryValueSleepAnalysisAsleepDeep: 'deep',
  HKCategoryValueSleepAnalysisAsleepREM: 'rem',
  HKCategoryValueSleepAnalysisAwake: 'awake',
};

/** `sourceName` -> platform-of-origin source + friendly device fallback (catalog P1/P2). */
export const DEVICE_SOURCE_MAP: Record<
  string,
  { source: string; device: string }
> = {
  "Sara's Apple Watch": { source: 'apple_health', device: 'Apple Watch' },
  "Sara's iPhone": { source: 'iphone', device: 'iPhone' },
  "Sara's Fitbit": { source: 'fitbit', device: 'Fitbit Sense 2' },
};
