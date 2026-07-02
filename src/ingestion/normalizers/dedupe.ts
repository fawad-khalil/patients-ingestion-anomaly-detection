/**
 * Natural-key dedup (catalog D1/D3). The key is `kind|effectiveTime|source|device`.
 * `creationDate` is deliberately excluded so re-ingested / out-of-order files
 * (D2) converge to the same row.
 */
export function dedupeKey(
  kind: string,
  effectiveTime: Date,
  source: string,
  device: string | null,
): string {
  return [kind, effectiveTime.toISOString(), source, device ?? ''].join('|');
}
