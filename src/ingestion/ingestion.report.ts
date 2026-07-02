/** A record the service refused to persist, with the reason why (catalog M1/T1). */
export interface IngestionDrop {
  reason: string;
  record: unknown;
}

/**
 * Per-run result. Every drop or flag is recorded here rather than swallowed —
 * visibility over silence.
 */
export interface IngestionReport {
  source: string;
  /** Records returned by the adapter. */
  received: number;
  /** Distinct rows upserted (idempotent on dedupeKey). */
  persisted: number;
  /** Records collapsed into an earlier one by identical dedupeKey. */
  duplicates: number;
  warnings: string[];
  drops: IngestionDrop[];
}

export function emptyReport(source: string): IngestionReport {
  return {
    source,
    received: 0,
    persisted: 0,
    duplicates: 0,
    warnings: [],
    drops: [],
  };
}
