import { Injectable } from '@nestjs/common';
import { PdfLayout, PdfRow } from '../pdf-text';
import {
  ParsedPdfDocument,
  ParsedPdfFinding,
  PdfParser,
} from '../parser-registry';

const HOSPITAL = 'Saudi German Hospital';
const REPORT_TYPE = 'renal_ultrasound';

/** Narrative markers that mean an impression line is reassuring, not a flag. */
const BENIGN_RE =
  /\bbenign\b|no follow-up|^normal\b|no hydronephrosis|no evidence of|\bpreserved\b/i;

/** "25/03/2026" -> UTC midnight. The report prints a date only, no time-of-day. */
function parseSghDate(value: string): Date {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) throw new Error(`Unparseable SGH exam date: ${value}`);
  const [, day, month, year] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

function findRow(
  rows: PdfRow[],
  predicate: (cell: string) => boolean,
): PdfRow | undefined {
  return rows.find((row) => row.cells.some(predicate));
}

/** The cell immediately following the one matching `label` in the same row. */
function cellAfter(row: PdfRow, label: string): string | undefined {
  const index = row.cells.findIndex((c) => c.trim() === label);
  return index === -1 ? undefined : row.cells[index + 1]?.trim();
}

/** Every row's cells joined into one reading-order string, for cross-row regex matches. */
function flatten(rows: PdfRow[]): string {
  return rows
    .map((row) => row.cells.join(' '))
    .join(' ')
    .replace(/\s+/g, ' ');
}

/** The narrative body between a `startLabel` section heading and the next one. */
function sectionText(
  rows: PdfRow[],
  startLabel: string,
  endLabel: string,
): string {
  const startIndex = rows.findIndex((r) => r.cells[0]?.trim() === startLabel);
  if (startIndex === -1) return '';
  const endIndex = rows.findIndex(
    (r, i) => i > startIndex && r.cells[0]?.trim() === endLabel,
  );
  const slice = rows.slice(
    startIndex + 1,
    endIndex === -1 ? undefined : endIndex,
  );
  return flatten(slice);
}

/** Splits a numbered impression list ("1. ... 2. ...") into discrete, unprefixed items. */
function splitImpressions(text: string): string[] {
  return text
    .split(/(?=\d+\.\s)/)
    .map((item) => item.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);
}

function measurement(
  name: string,
  valueNumeric: number,
  unit: string | null,
  raw: unknown,
  range?: { low: number | null; high: number | null; text: string },
): ParsedPdfFinding {
  const outOfRange =
    range === undefined
      ? null
      : (range.low !== null && valueNumeric < range.low) ||
        (range.high !== null && valueNumeric > range.high);
  return {
    findingType: 'measurement',
    name,
    valueNumeric,
    unit,
    referenceLow: range?.low ?? null,
    referenceHigh: range?.high ?? null,
    referenceText: range?.text ?? null,
    outOfRange,
    raw,
  };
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
 * Pure transform of the extracted layout into a renal ultrasound document +
 * findings. Kept side-effect free so it's unit-testable without a database.
 */
export function parseSghRenal(layout: PdfLayout): ParsedPdfDocument {
  const warnings: string[] = [];
  const rows = layout.rows;
  const text = flatten(rows);

  const idRow = findRow(rows, (c) => c.trim() === 'MRN:');
  const mrn = idRow ? cellAfter(idRow, 'MRN:') : undefined;
  const dateRow = findRow(rows, (c) => c.trim() === 'Exam Date:');
  const examDate = dateRow ? cellAfter(dateRow, 'Exam Date:') : undefined;
  if (!mrn || !examDate) {
    throw new Error('SGH renal ultrasound report is missing MRN or Exam Date');
  }

  const findings: ParsedPdfFinding[] = [];

  const rightKidney =
    /Right Kidney:\s*Measures\s*(\d+\.?\d*)\s*x\s*(\d+\.?\d*)\s*x\s*(\d+\.?\d*)\s*cm/i.exec(
      text,
    );
  const leftKidney =
    /Left Kidney:\s*Measures\s*(\d+\.?\d*)\s*x\s*(\d+\.?\d*)\s*x\s*(\d+\.?\d*)\s*cm/i.exec(
      text,
    );
  if (rightKidney) {
    findings.push(
      measurement(
        'Right Kidney Length',
        Number(rightKidney[1]),
        'cm',
        rightKidney[0],
      ),
    );
  } else {
    warnings.push('could not parse right kidney size');
  }
  if (leftKidney) {
    findings.push(
      measurement(
        'Left Kidney Length',
        Number(leftKidney[1]),
        'cm',
        leftKidney[0],
      ),
    );
  } else {
    warnings.push('could not parse left kidney size');
  }

  const corticalMatches = [
    ...text.matchAll(
      /Cortical thickness (?:measures )?approximately\s*(\d+\.?\d*)\s*cm/gi,
    ),
  ];
  const [rightCortical, leftCortical] = corticalMatches;
  if (rightCortical) {
    findings.push(
      measurement(
        'Right Cortical Thickness',
        Number(rightCortical[1]),
        'cm',
        rightCortical[0],
      ),
    );
  } else {
    warnings.push('could not parse right cortical thickness');
  }
  if (leftCortical) {
    findings.push(
      measurement(
        'Left Cortical Thickness',
        Number(leftCortical[1]),
        'cm',
        leftCortical[0],
      ),
    );
  } else {
    warnings.push('could not parse left cortical thickness');
  }

  const ri =
    /Resistive index \(RI\) measures\s*(\d+\.\d+)\s*on the right and\s*(\d+\.\d+)\s*on the left\s*\(upper limit of normal\s*(\d+\.\d+)\)/i.exec(
      text,
    );
  if (ri) {
    const [, right, left, upperLimit] = ri;
    const range = {
      low: null,
      high: Number(upperLimit),
      text: `upper limit of normal ${upperLimit}`,
    };
    findings.push(
      measurement(
        'Resistive Index (RI) - Right',
        Number(right),
        null,
        ri[0],
        range,
      ),
    );
    findings.push(
      measurement(
        'Resistive Index (RI) - Left',
        Number(left),
        null,
        ri[0],
        range,
      ),
    );
  } else {
    warnings.push('could not parse renal resistive indices');
  }

  const creatinine = /creatinine\s*\((\d+\.?\d*)\s*mg\/dL\)/i.exec(text);
  const egfr = /eGFR\s*\((\d+\.?\d*)\s*mL/i.exec(text);
  const acr = /ACR\s*(\d+\.?\d*)\s*mg\/g/i.exec(text);
  if (creatinine) {
    findings.push(
      measurement(
        'Creatinine (reported)',
        Number(creatinine[1]),
        'mg/dL',
        creatinine[0],
      ),
    );
  }
  if (egfr) {
    findings.push(
      measurement('eGFR (reported)', Number(egfr[1]), 'mL/min/1.73m²', egfr[0]),
    );
  }
  if (acr) {
    findings.push(
      measurement('ACR (reported)', Number(acr[1]), 'mg/g', acr[0]),
    );
  }
  if (!creatinine || !egfr || !acr) {
    warnings.push('could not parse one or more clinical-indication labs');
  }

  const impressionText = sectionText(rows, 'Impression:', 'Recommendation:');
  splitImpressions(impressionText).forEach((item, index) => {
    findings.push(impression(index, item));
  });

  return {
    facility: HOSPITAL,
    reportType: REPORT_TYPE,
    mrn,
    effectiveTime: parseSghDate(examDate),
    title: 'ULTRASOUND REPORT — RENAL',
    findings,
    warnings,
  };
}

/** Detects an SGH renal ultrasound report via its letterhead and section headings. */
function matchesSghRenal(layout: PdfLayout): boolean {
  return (
    layout.rawText.includes(HOSPITAL) &&
    layout.rawText.includes('ULTRASOUND REPORT') &&
    layout.rawText.includes('RENAL') &&
    layout.rawText.includes('Renal Doppler')
  );
}

@Injectable()
export class SghRenalParser implements PdfParser {
  readonly hospital = HOSPITAL;
  readonly reportType = REPORT_TYPE;

  matches(layout: PdfLayout): boolean {
    return matchesSghRenal(layout);
  }

  parse(layout: PdfLayout): ParsedPdfDocument {
    return parseSghRenal(layout);
  }
}
