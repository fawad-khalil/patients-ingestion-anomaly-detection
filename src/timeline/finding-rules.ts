import { DocumentFinding } from './entities/document-finding.entity';

/**
 * The clinically actionable subset: abnormal narrative impressions or
 * out-of-range measurements. Shared by the snapshot's `clinicalFindings`
 * section and the anomaly engine's document-finding detector so both use the
 * exact same qualifying rule.
 */
export function isClinicallyActionable(finding: DocumentFinding): boolean {
  return finding.significance === 'abnormal' || finding.outOfRange === true;
}
