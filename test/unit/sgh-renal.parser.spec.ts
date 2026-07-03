import { readFileSync } from 'fs';
import { join } from 'path';
import { extractPdfLayout, PdfLayout } from '../../src/ingestion/pdf/pdf-text';
import {
  SghRenalParser,
  parseSghRenal,
} from '../../src/ingestion/pdf/parsers/sgh-renal.parser';
import { ParsedPdfDocument } from '../../src/ingestion/pdf/parser-registry';

const pdfBuffer = readFileSync(
  join(__dirname, '../../data/renal_ultrasound_sgh.pdf'),
);

describe('parseSghRenal', () => {
  let layout: PdfLayout;
  let parsed: ParsedPdfDocument;

  beforeAll(async () => {
    layout = await extractPdfLayout(pdfBuffer);
    parsed = parseSghRenal(layout);
  });

  it('captures facility, report type, MRN, and true effectiveTime (exam date, history not current)', () => {
    expect(parsed.facility).toBe('Saudi German Hospital');
    expect(parsed.reportType).toBe('renal_ultrasound');
    expect(parsed.mrn).toBe('SGH-2019-077234');
    expect(parsed.effectiveTime.toISOString()).toBe('2026-03-25T00:00:00.000Z');
  });

  it('parses with no warnings from the clean fixture', () => {
    expect(parsed.warnings).toHaveLength(0);
  });

  const byName = (needle: string) =>
    parsed.findings.find((f) => f.name.includes(needle));

  it('captures kidney sizes and cortical thickness', () => {
    expect(byName('Right Kidney Length')).toMatchObject({
      valueNumeric: 10.2,
      unit: 'cm',
    });
    expect(byName('Left Kidney Length')).toMatchObject({
      valueNumeric: 10.0,
      unit: 'cm',
    });
    expect(byName('Right Cortical Thickness')).toMatchObject({
      valueNumeric: 1.3,
      unit: 'cm',
    });
    expect(byName('Left Cortical Thickness')).toMatchObject({
      valueNumeric: 1.2,
      unit: 'cm',
    });
  });

  it('flags both resistive indices against the report-stated upper limit of 0.70', () => {
    expect(byName('Resistive Index (RI) - Right')).toMatchObject({
      valueNumeric: 0.72,
      referenceHigh: 0.7,
      outOfRange: true,
    });
    expect(byName('Resistive Index (RI) - Left')).toMatchObject({
      valueNumeric: 0.74,
      referenceHigh: 0.7,
      outOfRange: true,
    });
  });

  it('captures the echoed clinical-indication labs', () => {
    expect(byName('Creatinine (reported)')).toMatchObject({
      valueNumeric: 1.1,
      unit: 'mg/dL',
    });
    expect(byName('eGFR (reported)')).toMatchObject({ valueNumeric: 62 });
    expect(byName('ACR (reported)')).toMatchObject({
      valueNumeric: 47.4,
      unit: 'mg/g',
    });
  });

  it('splits the numbered impression list into discrete findings, tagging significance', () => {
    const impressions = parsed.findings.filter(
      (f) => f.findingType === 'finding',
    );
    expect(impressions).toHaveLength(4);

    const nephropathy = impressions.find((f) =>
      f.text?.includes('diabetic nephropathy'),
    );
    expect(nephropathy?.significance).toBe('abnormal');

    const cyst = impressions.find((f) => f.text?.includes('Bosniak I'));
    expect(cyst?.text).toContain('no follow-up required');
    expect(cyst?.significance).toBeNull();
  });
});

describe('SghRenalParser.matches', () => {
  it('detects the SGH renal ultrasound layout via letterhead and section headings', async () => {
    const layout = await extractPdfLayout(pdfBuffer);
    const parser = new SghRenalParser();
    expect(parser.matches(layout)).toBe(true);
  });

  it('does not match an unrelated layout', () => {
    const parser = new SghRenalParser();
    expect(
      parser.matches({ rawText: 'Some other hospital report', rows: [] }),
    ).toBe(false);
  });
});
