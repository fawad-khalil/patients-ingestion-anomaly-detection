import { Injectable } from '@nestjs/common';
import { PdfLayout, PdfRow } from '../pdf-text';
import {
  ParsedPdfDocument,
  ParsedPdfFinding,
  PdfParser,
} from '../parser-registry';

const HOSPITAL = 'King Abdulaziz University Hospital';
const REPORT_TYPE = 'cbc';

const VALUE_RE = /^-?\d+(?:\.\d+)?$/;
const RANGE_RE = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/;

/** "01/04/2026" -> UTC midnight. The report prints a date only, no time-of-day. */
function parseKauhDate(value: string): Date {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) throw new Error(`Unparseable KAUH test date: ${value}`);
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

/**
 * Slice out the CBC table body: rows between the "Test Name" header and the footer.
 * The table has a consistent row pitch (~18pt in the source file); the footer starts
 * with a much larger gap. Bounding by that layout signal — rather than matching
 * footer text — keeps the boundary generic and avoids false "unparseable row"
 * warnings on footer/contact lines that don't resemble analyte rows anyway.
 */
function tableRows(rows: PdfRow[]): PdfRow[] {
  const headerIndex = rows.findIndex(
    (row) => row.cells[0]?.trim() === 'Test Name',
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

/** Order-tolerant: whichever of the two trailing cells is the bare number is the value. */
function parseRow(
  row: PdfRow,
): { value: number; low: number; high: number; text: string } | null {
  const [, a, b] = row.cells;
  if (a === undefined || b === undefined) return null;

  const aIsRange = RANGE_RE.exec(a);
  const bIsRange = RANGE_RE.exec(b);

  let valueStr: string;
  let rangeMatch: RegExpExecArray;
  if (VALUE_RE.test(a) && bIsRange) {
    valueStr = a;
    rangeMatch = bIsRange;
  } else if (VALUE_RE.test(b) && aIsRange) {
    valueStr = b;
    rangeMatch = aIsRange;
  } else {
    return null;
  }

  return {
    value: Number(valueStr),
    low: Number(rangeMatch[1]),
    high: Number(rangeMatch[2]),
    text: rangeMatch[0],
  };
}

/**
 * Pure transform of the extracted layout into a CBC document + findings. Kept
 * side-effect free so it's unit-testable without a database.
 */
export function parseKauhCbc(layout: PdfLayout): ParsedPdfDocument {
  const warnings: string[] = [];

  const idRow = findRow(layout.rows, (c) => c.trim() === 'MRN:');
  const mrn = idRow ? cellAfter(idRow, 'MRN:') : undefined;
  const testDate = idRow ? cellAfter(idRow, 'Test Date:') : undefined;
  if (!mrn || !testDate) {
    throw new Error('KAUH CBC report is missing MRN or Test Date');
  }

  const findings: ParsedPdfFinding[] = [];
  for (const row of tableRows(layout.rows)) {
    const parsed = parseRow(row);
    if (!parsed) {
      warnings.push(`unparseable CBC row: ${JSON.stringify(row.cells)}`);
      continue;
    }
    const { value, low, high, text } = parsed;
    findings.push({
      name: row.cells[0].trim(),
      valueNumeric: value,
      unit: null,
      referenceLow: low,
      referenceHigh: high,
      referenceText: text,
      outOfRange: value < low || value > high,
      raw: row.cells,
    });
  }

  return {
    facility: HOSPITAL,
    reportType: REPORT_TYPE,
    mrn,
    effectiveTime: parseKauhDate(testDate),
    title: 'LABORATORY REPORT',
    findings,
    warnings,
  };
}

/** Detects a KAUH CBC report via its letterhead, section heading, and a signature analyte. */
function matchesKauhCbc(layout: PdfLayout): boolean {
  return (
    layout.rawText.includes(HOSPITAL) &&
    layout.rawText.includes('LABORATORY REPORT') &&
    layout.rawText.includes('Hemoglobin')
  );
}

@Injectable()
export class KauhCbcParser implements PdfParser {
  readonly hospital = HOSPITAL;
  readonly reportType = REPORT_TYPE;

  matches(layout: PdfLayout): boolean {
    return matchesKauhCbc(layout);
  }

  parse(layout: PdfLayout): ParsedPdfDocument {
    return parseKauhCbc(layout);
  }
}
