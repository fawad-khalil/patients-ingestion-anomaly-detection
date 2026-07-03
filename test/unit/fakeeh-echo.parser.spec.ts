import { readFileSync } from 'fs';
import { join } from 'path';
import { extractPdfLayout, PdfLayout } from '../../src/ingestion/pdf/pdf-text';
import {
  FakeehEchoParser,
  parseFakeehEcho,
} from '../../src/ingestion/pdf/parsers/fakeeh-echo.parser';
import { ParsedPdfDocument } from '../../src/ingestion/pdf/parser-registry';

const pdfBuffer = readFileSync(
  join(__dirname, '../../data/echocardiogram_fakeeh.pdf'),
);

describe('parseFakeehEcho', () => {
  let layout: PdfLayout;
  let parsed: ParsedPdfDocument;

  beforeAll(async () => {
    layout = await extractPdfLayout(pdfBuffer);
    parsed = parseFakeehEcho(layout);
  });

  it('captures facility, report type, MRN, and true effectiveTime (study date, history not current)', () => {
    expect(parsed.facility).toBe('Dr. Soliman Fakeeh Hospital');
    expect(parsed.reportType).toBe('echocardiogram');
    expect(parsed.mrn).toBe('SFH-2005-031442');
    expect(parsed.effectiveTime.toISOString()).toBe('2026-02-18T00:00:00.000Z');
  });

  it('parses with no warnings from the clean fixture', () => {
    expect(parsed.warnings).toHaveLength(0);
  });

  const byName = (needle: string) =>
    parsed.findings.find((f) => f.name.includes(needle));

  it('flags IVSd/PWd as LVH against the printed 6-11mm range', () => {
    expect(byName('IVSd')).toMatchObject({
      valueNumeric: 13,
      unit: 'mm',
      outOfRange: true,
    });
    expect(byName('PWd')).toMatchObject({
      valueNumeric: 12,
      unit: 'mm',
      outOfRange: true,
    });
  });

  it('captures EF as preserved (58%, within the >55% normal range)', () => {
    expect(byName('Ejection Fraction (EF)')).toMatchObject({
      valueNumeric: 58,
      unit: '%',
      outOfRange: false,
    });
  });

  it('flags LV Mass Index and Left Atrial Diameter against their printed ranges', () => {
    expect(byName('LV Mass Index')).toMatchObject({
      valueNumeric: 118,
      outOfRange: true,
    });
    expect(byName('Left Atrial Diameter')).toMatchObject({
      valueNumeric: 42,
      outOfRange: true,
    });
  });

  it('captures E/A ratio and deceleration time, flagging deceleration as prolonged', () => {
    expect(byName('E/A Ratio')).toMatchObject({ valueNumeric: 0.8 });
    expect(byName('Deceleration Time')).toMatchObject({
      valueNumeric: 240,
      outOfRange: true,
    });
  });

  it('splits the numbered impression list into discrete findings, tagging significance', () => {
    const impressions = parsed.findings.filter(
      (f) => f.findingType === 'finding',
    );
    expect(impressions).toHaveLength(6);

    const diastolic = impressions.find((f) =>
      f.text?.includes('Grade I diastolic dysfunction'),
    );
    expect(diastolic).toBeDefined();
    expect(diastolic?.significance).toBe('abnormal');

    const preservedEf = impressions.find((f) =>
      f.text?.includes('Preserved left ventricular'),
    );
    expect(preservedEf?.significance).toBeNull();
  });
});

describe('FakeehEchoParser.matches', () => {
  it('detects the Fakeeh echocardiogram layout via letterhead and section heading', async () => {
    const layout = await extractPdfLayout(pdfBuffer);
    const parser = new FakeehEchoParser();
    expect(parser.matches(layout)).toBe(true);
  });

  it('does not match an unrelated layout', () => {
    const parser = new FakeehEchoParser();
    expect(
      parser.matches({ rawText: 'Some other hospital report', rows: [] }),
    ).toBe(false);
  });
});
