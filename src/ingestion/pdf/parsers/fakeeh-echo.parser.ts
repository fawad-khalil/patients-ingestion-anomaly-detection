import { Injectable } from '@nestjs/common';
import { PdfLayout, PdfRow } from '../pdf-text';
import {
  ParsedPdfDocument,
  ParsedPdfFinding,
  PdfParser,
} from '../parser-registry';

const HOSPITAL = 'Dr. Soliman Fakeeh Hospital';
const REPORT_TYPE = 'echocardiogram';

/** Narrative markers that mean an impression line is reassuring, not a flag. */
const BENIGN_RE =
  /\bbenign\b|no follow-up|^normal\b|no hydronephrosis|no evidence of|\bpreserved\b/i;

/** "18/02/2026" -> UTC midnight. The report prints a date only, no time-of-day. */
function parseFakeehDate(value: string): Date {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) throw new Error(`Unparseable Fakeeh study date: ${value}`);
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

/**
 * Slice out the measurements table body: rows between the "Parameter" header
 * and the footer. Bounded by row pitch, like the KAUH CBC table — the table
 * has a consistent ~15pt row pitch; the footer starts with a much larger gap.
 */
function tableRows(rows: PdfRow[]): PdfRow[] {
  const headerIndex = rows.findIndex(
    (row) => row.cells[0]?.trim() === 'Parameter',
  );
  if (headerIndex === -1) return [];

  const body: PdfRow[] = [];
  let pitch: number | null = null;
  let lastY = rows[headerIndex].y;

  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const gap = lastY - row.y;
    if (pitch !== null && gap > pitch * 1.6) break;
    body.push(row);
    if (pitch === null) pitch = gap;
    lastY = row.y;
  }

  return body;
}

/** Splits a "13 mm" / "58%" / "0.8" value cell into its number and unit. */
function parseValueCell(cell: string): { value: number; unit: string | null } {
  const match = /^(-?\d+(?:\.\d+)?)\s*(.*)$/.exec(cell.trim());
  if (!match) throw new Error(`Unparseable echo value cell: ${cell}`);
  const unit = match[2].trim();
  return { value: Number(match[1]), unit: unit === '' ? null : unit };
}

/** Parses a "39 - 53 mm" / "> 55%" / "< 95 g/m²" range cell into bounds, as printed. */
function parseRangeCell(cell: string): {
  low: number | null;
  high: number | null;
  text: string;
} {
  const text = cell.trim();
  const between = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (between)
    return { low: Number(between[1]), high: Number(between[2]), text };
  const above = /^>\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (above) return { low: Number(above[1]), high: null, text };
  const below = /^<\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (below) return { low: null, high: Number(below[1]), text };
  throw new Error(`Unparseable echo range cell: ${cell}`);
}

function isOutOfRange(
  value: number,
  low: number | null,
  high: number | null,
): boolean {
  if (low !== null && value < low) return true;
  if (high !== null && value > high) return true;
  return false;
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
 * Pure transform of the extracted layout into an echocardiogram document +
 * findings. Kept side-effect free so it's unit-testable without a database.
 */
export function parseFakeehEcho(layout: PdfLayout): ParsedPdfDocument {
  const warnings: string[] = [];
  const rows = layout.rows;

  const idRow = findRow(rows, (c) => c.trim() === 'MRN:');
  const mrn = idRow ? cellAfter(idRow, 'MRN:') : undefined;
  const dateRow = findRow(rows, (c) => c.trim() === 'Study Date:');
  const studyDate = dateRow ? cellAfter(dateRow, 'Study Date:') : undefined;
  if (!mrn || !studyDate) {
    throw new Error(
      'Fakeeh echocardiogram report is missing MRN or Study Date',
    );
  }

  const findings: ParsedPdfFinding[] = [];
  for (const row of tableRows(rows)) {
    const [name, valueCell, rangeCell] = row.cells;
    if (
      name === undefined ||
      valueCell === undefined ||
      rangeCell === undefined
    ) {
      warnings.push(`unparseable echo table row: ${JSON.stringify(row.cells)}`);
      continue;
    }
    const { value, unit } = parseValueCell(valueCell);
    const { low, high, text } = parseRangeCell(rangeCell);
    findings.push({
      findingType: 'measurement',
      name: name.trim(),
      valueNumeric: value,
      unit,
      referenceLow: low,
      referenceHigh: high,
      referenceText: text,
      outOfRange: isOutOfRange(value, low, high),
      raw: row.cells,
    });
  }

  const impressionText = sectionText(
    rows,
    'Impression:',
    'Clinical Correlation:',
  );
  splitImpressions(impressionText).forEach((item, index) => {
    findings.push(impression(index, item));
  });

  return {
    facility: HOSPITAL,
    reportType: REPORT_TYPE,
    mrn,
    effectiveTime: parseFakeehDate(studyDate),
    title: 'TRANSTHORACIC ECHOCARDIOGRAM REPORT',
    findings,
    warnings,
  };
}

/** Detects a Fakeeh echocardiogram report via its letterhead and section heading. */
function matchesFakeehEcho(layout: PdfLayout): boolean {
  return (
    layout.rawText.includes(HOSPITAL) &&
    layout.rawText.includes('ECHOCARDIOGRAM REPORT') &&
    layout.rawText.includes('Ejection Fraction')
  );
}

@Injectable()
export class FakeehEchoParser implements PdfParser {
  readonly hospital = HOSPITAL;
  readonly reportType = REPORT_TYPE;

  matches(layout: PdfLayout): boolean {
    return matchesFakeehEcho(layout);
  }

  parse(layout: PdfLayout): ParsedPdfDocument {
    return parseFakeehEcho(layout);
  }
}
