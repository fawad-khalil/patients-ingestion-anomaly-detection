import { detectDocumentFindingAnomalies } from '../../src/anomalies/detectors/document-finding.detector';
import { DocumentFinding } from '../../src/timeline/entities/document-finding.entity';
import { ClinicalDocument } from '../../src/timeline/entities/clinical-document.entity';
import { CaptureMethod } from '../../src/timeline/entities/observation.entity';

const PATIENT_ID = 'p1';
let seq = 0;

function document(overrides: Partial<ClinicalDocument>): ClinicalDocument {
  seq += 1;
  return {
    id: `doc${seq}`,
    patientId: PATIENT_ID,
    patient: undefined,
    title: null,
    effectiveTime: new Date('2026-02-01T00:00:00.000Z'),
    source: 'sgh',
    captureMethod: CaptureMethod.Lab,
    mrn: null,
    raw: {},
    findings: [],
    createdAt: new Date(),
    ...overrides,
  } as ClinicalDocument;
}

function finding(
  doc: ClinicalDocument,
  overrides: Partial<DocumentFinding>,
): DocumentFinding {
  seq += 1;
  return {
    id: `f${seq}`,
    documentId: doc.id,
    document: doc,
    patientId: PATIENT_ID,
    patient: undefined,
    valueNumeric: null,
    unit: null,
    referenceLow: null,
    referenceHigh: null,
    referenceText: null,
    outOfRange: null,
    significance: null,
    text: null,
    raw: {},
    createdAt: new Date(),
    ...overrides,
  } as DocumentFinding;
}

describe('detectDocumentFindingAnomalies', () => {
  it('flags a document with a narrative abnormal finding as high severity, carrying all findings as evidence', () => {
    const doc = document({ facility: 'SGH', reportType: 'renal_ultrasound' });
    const narrative = finding(doc, {
      name: 'Impression',
      significance: 'abnormal',
      text: 'Early diabetic nephropathy.',
    });
    const reassuring = finding(doc, {
      name: 'Ejection Fraction',
      valueNumeric: '58',
      outOfRange: false,
    });

    const [anomaly] = detectDocumentFindingAnomalies([narrative, reassuring]);
    expect(anomaly.severity).toBe('high');
    expect(anomaly.title).toBe('Early diabetic nephropathy.');
    // Reassuring, non-actionable findings ride along as context.
    const evidenceFindings = anomaly.evidence.findings as { id: string }[];
    expect(evidenceFindings).toHaveLength(2);
    expect(evidenceFindings.map((f) => f.id)).toEqual(
      expect.arrayContaining([narrative.id, reassuring.id]),
    );
  });

  it('flags an out-of-range-only document as moderate severity with a summarized title', () => {
    const doc = document({ facility: 'KAUH', reportType: 'cbc' });
    const hemoglobin = finding(doc, {
      name: 'Hemoglobin (Hb)',
      valueNumeric: '11.8',
      outOfRange: true,
    });

    const [anomaly] = detectDocumentFindingAnomalies([hemoglobin]);
    expect(anomaly.severity).toBe('moderate');
    expect(anomaly.title).toBe(
      '1 out-of-range cbc value(s): Hemoglobin (Hb) 11.8',
    );
  });

  it('skips a document with zero clinically-actionable findings', () => {
    const doc = document({ facility: 'KAUH', reportType: 'cbc' });
    const normal = finding(doc, {
      name: 'WBC',
      valueNumeric: '6.0',
      outOfRange: false,
      significance: null,
    });

    expect(detectDocumentFindingAnomalies([normal])).toHaveLength(0);
  });

  it('groups by document, emitting one anomaly per document', () => {
    const docA = document({ facility: 'SGH', reportType: 'renal_ultrasound' });
    const docB = document({ facility: 'Fakeeh', reportType: 'echocardiogram' });

    const findings = [
      finding(docA, { name: 'ACR', valueNumeric: '47.4', outOfRange: true }),
      finding(docB, {
        name: 'Impression',
        significance: 'abnormal',
        text: 'LVH.',
      }),
    ];

    const anomalies = detectDocumentFindingAnomalies(findings);
    expect(anomalies).toHaveLength(2);
    expect(new Set(anomalies.map((a) => a.evidence.reportType))).toEqual(
      new Set(['renal_ultrasound', 'echocardiogram']),
    );
  });
});
