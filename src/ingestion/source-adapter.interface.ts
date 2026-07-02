import {
  CaptureMethod,
  ObservationKind,
} from '../timeline/entities/observation.entity';

/**
 * A single normalized reading, source-agnostic and ready to persist. Adapters
 * emit these using the shared normalizers; the service dedups and upserts them.
 * Generated columns (id, createdAt) and the dedupeKey are added downstream.
 */
export interface CanonicalRecord {
  patientId: string;
  kind: ObservationKind;
  valueNumeric: number | null;
  valueSecondary: number | null;
  unit: string;
  /** UTC instant. */
  effectiveTime: Date;
  source: string;
  sourceDevice: string | null;
  captureMethod: CaptureMethod;
  /** Original payload, retained for audit/repro. */
  raw: unknown;
  qualityFlags?: Record<string, unknown> | null;
}

/**
 * The extensibility seam: onboarding a new hospital/device = implement this one
 * interface and register it. Source-specific quirks (I1/P1/F1) stay local to the
 * adapter; shared logic lives in the normalizers.
 */
export interface SourceAdapter {
  /** Stable identifier this adapter is registered under. */
  readonly source: string;
  parse(input: unknown): CanonicalRecord[];
}
