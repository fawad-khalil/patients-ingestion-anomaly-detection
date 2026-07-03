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
import { PdfLayout } from '../pdf/pdf-text';
import { KauhChestXrayParser } from '../pdf/parsers/kauh-chest-xray.parser';

/**
 * Ingests a photographed report (not a PDF) via a committed manual
 * transcription, run through the same `ParsedPdfDocument` pipeline as the PDF
 * sources. Provenance is honest: `captureMethod = imaging` and
 * `raw.extraction = 'manual_transcription'` record that the text came from a
 * human transcription, not automated extraction.
 *
 * Extension path: OCR (e.g. `tesseract.js`) is a swap of the parser injected
 * here for one that derives the transcription text from the image itself —
 * this adapter's interface and everything downstream (findings, snapshot,
 * anomaly detection) stays unchanged.
 */
@Injectable()
export class ImageReportAdapter {
  constructor(
    private readonly patients: PatientsService,
    private readonly parser: KauhChestXrayParser,
    @InjectRepository(ClinicalDocument)
    private readonly documents: Repository<ClinicalDocument>,
    @InjectRepository(DocumentFinding)
    private readonly findings: Repository<DocumentFinding>,
  ) {}

  async ingest(
    transcription: string,
    source: string,
  ): Promise<IngestionReport> {
    const report = emptyReport(source);
    const layout: PdfLayout = { rawText: transcription, rows: [] };

    const parsed = this.parser.parse(layout);
    report.warnings.push(...parsed.warnings);
    report.received = parsed.findings.length;

    const patient = await this.patients.getByFacilityMrn(
      parsed.facility,
      parsed.mrn,
    );

    // Idempotent: re-ingesting the same document replaces rather than duplicates.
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
        captureMethod: CaptureMethod.Imaging,
        mrn: parsed.mrn,
        raw: { text: transcription, extraction: 'manual_transcription' },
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
