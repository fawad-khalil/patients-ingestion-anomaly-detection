import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { PatientsService } from '../../patients/patients.service';
import { ClinicalDocument } from '../../timeline/entities/clinical-document.entity';
import { CaptureMethod } from '../../timeline/entities/observation.entity';
import {
  DocumentFinding,
  FindingType,
} from '../../timeline/entities/document-finding.entity';
import { emptyReport, IngestionReport } from '../ingestion.report';
import { extractPdfLayout } from '../pdf/pdf-text';
import { PdfParserRegistry } from '../pdf/parser-registry';

/**
 * Generic PDF ingestion: text/layout extraction -> parser registry -> findings.
 * Per-hospital/report-type quirks live in the registered parsers; this class only
 * orchestrates extraction, patient resolution, and idempotent persistence.
 */
@Injectable()
export class PdfAdapter {
  constructor(
    private readonly patients: PatientsService,
    private readonly registry: PdfParserRegistry,
    @InjectRepository(ClinicalDocument)
    private readonly documents: Repository<ClinicalDocument>,
    @InjectRepository(DocumentFinding)
    private readonly findings: Repository<DocumentFinding>,
  ) {}

  async ingest(buffer: Buffer, source: string): Promise<IngestionReport> {
    const report = emptyReport(source);
    const layout = await extractPdfLayout(buffer);

    const parser = this.registry.resolve(layout);
    if (!parser) {
      const reason =
        'No PDF parser registered for the detected hospital/report type';
      report.warnings.push(reason);
      report.drops.push({ reason, record: layout.rawText.slice(0, 200) });
      return report;
    }

    const parsed = parser.parse(layout);
    report.warnings.push(...parsed.warnings);
    report.received = parsed.findings.length;

    const patient = await this.patients.getByFacilityMrn(
      parsed.facility,
      parsed.mrn,
    );

    // Idempotent: re-ingesting the same document replaces rather than duplicates
    // (ClinicalDocument/DocumentFinding have no dedupeKey, unlike Observation).
    const existing = await this.documents.find({
      where: {
        patientId: patient.id,
        facility: parsed.facility,
        reportType: parsed.reportType,
        effectiveTime: parsed.effectiveTime,
      },
    });
    if (existing.length > 0) {
      const ids = existing.map((d) => d.id);
      await this.findings.delete({ documentId: In(ids) });
      await this.documents.delete({ id: In(ids) });
    }

    const document = await this.documents.save(
      this.documents.create({
        patientId: patient.id,
        facility: parsed.facility,
        reportType: parsed.reportType,
        title: parsed.title,
        effectiveTime: parsed.effectiveTime,
        source,
        captureMethod: CaptureMethod.Lab,
        mrn: parsed.mrn,
        raw: layout.rawText,
      }),
    );

    for (const finding of parsed.findings) {
      await this.findings.insert({
        documentId: document.id,
        patientId: patient.id,
        findingType:
          finding.findingType === 'finding'
            ? FindingType.Finding
            : FindingType.Measurement,
        name: finding.name,
        valueNumeric:
          finding.valueNumeric === null ? null : String(finding.valueNumeric),
        unit: finding.unit,
        referenceLow:
          finding.referenceLow === null ? null : String(finding.referenceLow),
        referenceHigh:
          finding.referenceHigh === null ? null : String(finding.referenceHigh),
        referenceText: finding.referenceText,
        outOfRange: finding.outOfRange,
        significance: finding.significance ?? null,
        text: finding.text ?? null,
        raw: finding.raw,
      } as unknown as QueryDeepPartialEntity<DocumentFinding>);
      report.persisted += 1;
    }

    return report;
  }
}
