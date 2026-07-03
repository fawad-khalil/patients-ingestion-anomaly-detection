import { Injectable } from '@nestjs/common';
import { PdfLayout } from './pdf-text';

/**
 * A finding extracted from a PDF: either a quantitative measurement (value +
 * range, as printed) or a narrative impression (text, no numeric value).
 * `findingType` defaults to 'measurement' when omitted, so commit-07's
 * measurement-only parser needs no changes.
 */
export interface ParsedPdfFinding {
  findingType?: 'measurement' | 'finding';
  name: string;
  valueNumeric: number | null;
  unit: string | null;
  referenceLow: number | null;
  referenceHigh: number | null;
  referenceText: string | null;
  outOfRange: boolean | null;
  /** Narrative text for impression-type findings. */
  text?: string | null;
  /** Clinical significance tag where clearly abnormal. */
  significance?: string | null;
  raw: unknown;
}

/** The pure result of parsing one PDF document — no DB, so parsers stay unit-testable. */
export interface ParsedPdfDocument {
  facility: string;
  reportType: string;
  mrn: string;
  effectiveTime: Date;
  title: string | null;
  findings: ParsedPdfFinding[];
  warnings: string[];
}

/**
 * The extensibility seam for PDFs: onboarding a hospital+report layout = implement
 * this interface and register it. Detection (matches) and extraction (parse) are
 * both hospital-specific; the registry and PdfAdapter stay generic.
 */
export interface PdfParser {
  readonly hospital: string;
  readonly reportType: string;
  matches(layout: PdfLayout): boolean;
  parse(layout: PdfLayout): ParsedPdfDocument;
}

/** The DI-owned list of registered PDF parsers, tried in registration order. */
@Injectable()
export class PdfParserRegistry {
  private readonly parsers: PdfParser[] = [];

  register(parser: PdfParser): void {
    if (
      this.parsers.some(
        (p) =>
          p.hospital === parser.hospital && p.reportType === parser.reportType,
      )
    ) {
      throw new Error(
        `Parser already registered for "${parser.hospital}" / "${parser.reportType}"`,
      );
    }
    this.parsers.push(parser);
  }

  resolve(layout: PdfLayout): PdfParser | undefined {
    return this.parsers.find((p) => p.matches(layout));
  }
}
