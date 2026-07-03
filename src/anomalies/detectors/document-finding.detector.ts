import { DocumentFinding } from '../../timeline/entities/document-finding.entity';
import { isClinicallyActionable } from '../../timeline/finding-rules';
import { DetectedAnomaly } from '../types';

/**
 * Groups findings by source document (not keyword/name matching — this
 * dataset's narrative findings are generically named "Impression N", but
 * each document maps to exactly one clinical theme: nephropathy, LVH +
 * diastolic dysfunction, cardiomegaly progression, anemia). A document with
 * zero clinically-actionable findings (the same predicate `buildClinicalFindings`
 * uses) is skipped entirely; a qualifying document surfaces ALL of its
 * findings as evidence (not just the actionable subset) so context like
 * eGFR/ACR/Creatinine — clinically relevant but not `outOfRange`-flagged by
 * the parser — still rides along, and reassuring numbers like echo's EF 58%
 * stay visible alongside the abnormal ones.
 */
export function detectDocumentFindingAnomalies(
  findings: DocumentFinding[],
): DetectedAnomaly[] {
  const byDocument = new Map<string, DocumentFinding[]>();
  for (const f of findings) {
    const bucket = byDocument.get(f.documentId) ?? [];
    bucket.push(f);
    byDocument.set(f.documentId, bucket);
  }

  const anomalies: DetectedAnomaly[] = [];
  for (const [, documentFindings] of byDocument) {
    const qualifying = documentFindings.filter(isClinicallyActionable);
    if (qualifying.length === 0) continue;

    const document = documentFindings[0].document;
    const narratives = qualifying.filter((f) => f.text !== null);
    const severity = narratives.length > 0 ? 'high' : 'moderate';

    const title =
      narratives.length > 0
        ? narratives.map((f) => f.text).join(' ')
        : `${qualifying.length} out-of-range ${document.reportType} value(s): ${qualifying
            .map((f) => `${f.name} ${f.valueNumeric}`)
            .join(', ')}`;

    anomalies.push({
      category: 'document_finding',
      severity,
      title,
      description: `${document.facility} ${document.reportType} (${document.effectiveTime.toISOString().slice(0, 10)}): ${title}`,
      effectiveTime: document.effectiveTime,
      relatedObservationIds: documentFindings.map((f) => f.id),
      evidence: {
        reportType: document.reportType,
        facility: document.facility,
        findings: documentFindings.map((f) => ({
          id: f.id,
          name: f.name,
          valueNumeric: f.valueNumeric,
          unit: f.unit,
          text: f.text,
          significance: f.significance,
          outOfRange: f.outOfRange,
        })),
      },
      corroborationCount: qualifying.length,
    });
  }
  return anomalies;
}
