import { Injectable } from '@nestjs/common';
import { PdfLayout } from '../pdf-text';
import {
  ParsedPdfDocument,
  ParsedPdfFinding,
  PdfParser,
} from '../parser-registry';

const HOSPITAL = 'King Abdulaziz University Hospital';
const REPORT_TYPE = 'chest_xray';

/** Narrative markers that mean an impression line is reassuring, not a flag. */
const BENIGN_RE =
  /no acute\b|no evidence of|\bpreserved\b|\bbenign\b|no follow-up/i;

/** "30/03/2026" -> UTC midnight. The report prints a date only for the test time. */
function parseKauhDate(value: string): Date {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) throw new Error(`Unparseable KAUH test date: ${value}`);
  const [, day, month, year] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

/** Splits a numbered impression list ("1. ... 2. ...") into discrete, unprefixed items. */
function splitImpressions(text: string): string[] {
  return text
    .split(/(?=\d+\.\s)/)
    .map((item) => item.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);
}

function impression(index: number, text: string): ParsedPdfFinding {
  return {
    findingType: 'finding',
    name: `Impression ${index + 1}`,
    valueNumeric: null,
    unit: null,
    referenceLow: null,
    referenceHigh: null,
    referenceText: null,
    outOfRange: null,
    text,
    significance: BENIGN_RE.test(text) ? null : 'abnormal',
    raw: text,
  };
}

/**
 * Pure transform of the transcribed report text into a chest X-ray document +
 * findings. Same `ParsedPdfDocument` shape and parsing style as the PDF
 * parsers (07/08); operates on `layout.rawText` since a manual transcription
 * has no positional (x/y) structure to reconstruct table rows from.
 */
export function parseKauhChestXray(layout: PdfLayout): ParsedPdfDocument {
  const warnings: string[] = [];
  const text = layout.rawText;

  const mrnMatch = /MRN\s*:\s*(\S+)/.exec(text);
  const dateMatch = /Test Time\s*:\s*(\d{2}\/\d{2}\/\d{4})/.exec(text);
  if (!mrnMatch || !dateMatch) {
    throw new Error(
      'KAUH chest X-ray transcription is missing MRN or Test Time',
    );
  }

  const findings: ParsedPdfFinding[] = [];

  const ctr =
    /cardiothoracic ratio of\s*(\d+\.\d+)\s*\(previously\s*(\d+\.\d+)\)/i.exec(
      text,
    );
  if (ctr) {
    findings.push({
      findingType: 'measurement',
      name: 'Cardiothoracic Ratio (CTR)',
      valueNumeric: Number(ctr[1]),
      unit: null,
      referenceLow: null,
      referenceHigh: null,
      referenceText: `previously ${ctr[2]}`,
      outOfRange: null,
      raw: ctr[0],
    });
  } else {
    warnings.push('could not parse cardiothoracic ratio (CTR)');
  }

  const impressionMatch = /IMPRESSION:\s*([\s\S]*?)\n\s*\n\s*DR\./i.exec(text);
  if (impressionMatch) {
    splitImpressions(impressionMatch[1]).forEach((item, index) => {
      findings.push(impression(index, item));
    });
  } else {
    warnings.push('could not parse impression list');
  }

  return {
    facility: HOSPITAL,
    reportType: REPORT_TYPE,
    mrn: mrnMatch[1],
    effectiveTime: parseKauhDate(dateMatch[1]),
    title: 'CHEST X-RAY REPORT — PA AND LATERAL',
    findings,
    warnings,
  };
}

/** Detects the KAUH chest X-ray report via its letterhead and section headings. */
function matchesKauhChestXray(layout: PdfLayout): boolean {
  return (
    layout.rawText.includes(HOSPITAL) &&
    layout.rawText.includes('Chest X-ray') &&
    layout.rawText.includes('cardiothoracic ratio')
  );
}

@Injectable()
export class KauhChestXrayParser implements PdfParser {
  readonly hospital = HOSPITAL;
  readonly reportType = REPORT_TYPE;

  matches(layout: PdfLayout): boolean {
    return matchesKauhChestXray(layout);
  }

  parse(layout: PdfLayout): ParsedPdfDocument {
    return parseKauhChestXray(layout);
  }
}
