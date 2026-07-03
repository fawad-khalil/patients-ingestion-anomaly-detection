import { readFileSync } from 'fs';
import { join } from 'path';
import { extractPdfLayout, PdfLayout } from '../../src/ingestion/pdf/pdf-text';
import {
  KauhCbcParser,
  parseKauhCbc,
} from '../../src/ingestion/pdf/parsers/kauh-cbc.parser';
import { ParsedPdfDocument } from '../../src/ingestion/pdf/parser-registry';
import { PdfAdapter } from '../../src/ingestion/adapters/pdf.adapter';
import { PdfParserRegistry } from '../../src/ingestion/pdf/parser-registry';

const pdfBuffer = readFileSync(join(__dirname, '../../data/lab_cbc_kauh.pdf'));

describe('parseKauhCbc', () => {
  let layout: PdfLayout;
  let parsed: ParsedPdfDocument;

  beforeAll(async () => {
    layout = await extractPdfLayout(pdfBuffer);
    parsed = parseKauhCbc(layout);
  });

  it('extracts 26 findings (~25 per spec) with no warnings from the clean fixture', () => {
    expect(parsed.findings).toHaveLength(26);
    expect(parsed.warnings).toHaveLength(0);
  });

  it('captures facility, report type, MRN, and test date', () => {
    expect(parsed.facility).toBe('King Abdulaziz University Hospital');
    expect(parsed.reportType).toBe('cbc');
    expect(parsed.mrn).toBe('2016-044891');
    expect(parsed.effectiveTime.toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });

  const byName = (needle: string) =>
    parsed.findings.find((f) => f.name.includes(needle));

  it('flags Hb, HCT, and MCH out of range against their printed ranges', () => {
    expect(byName('Hemoglobin (Hb)')).toMatchObject({
      valueNumeric: 11.8,
      referenceLow: 12,
      referenceHigh: 15,
      outOfRange: true,
    });
    expect(byName('Hematocrit')).toMatchObject({
      valueNumeric: 35.2,
      referenceLow: 36,
      referenceHigh: 46,
      outOfRange: true,
    });
    expect(byName('Mean Cell Hemoglobin (MCH)')).toMatchObject({
      valueNumeric: 28.8,
      referenceLow: 32,
      referenceHigh: 36,
      outOfRange: true,
    });
  });

  it('does not flag WBC 7.20, which is within its 4.5-13.5 range', () => {
    expect(byName('White Blood Cell Count (WBC)')).toMatchObject({
      valueNumeric: 7.2,
      referenceLow: 4.5,
      referenceHigh: 13.5,
      outOfRange: false,
    });
  });

  it('records unit as null (the report prints no units column) and name as printed', () => {
    expect(parsed.findings.every((f) => f.unit === null)).toBe(true);
    expect(
      parsed.findings.some((f) => f.name === 'Automated Neucleated RBC K/uL'),
    ).toBe(true);
  });
});

describe('KauhCbcParser.matches', () => {
  it('detects the KAUH CBC layout by hospital, section heading, and a signature analyte', async () => {
    const layout = await extractPdfLayout(pdfBuffer);
    const parser = new KauhCbcParser();
    expect(parser.matches(layout)).toBe(true);
  });

  it('does not match an unrelated layout', () => {
    const parser = new KauhCbcParser();
    expect(
      parser.matches({ rawText: 'Some other hospital report', rows: [] }),
    ).toBe(false);
  });
});

describe('PdfAdapter.ingest', () => {
  function fakePatientsService() {
    return {
      getByFacilityMrn: jest.fn(async () => ({ id: 'patient-1' })),
    };
  }

  function fakeDocumentsRepo() {
    const rows = new Map<string, Record<string, unknown>>();
    let seq = 0;
    return {
      rows,
      find: jest.fn(async () => [...rows.values()]),
      create: jest.fn((entity: Record<string, unknown>) => entity),
      save: jest.fn(async (entity: Record<string, unknown>) => {
        seq += 1;
        const saved = { ...entity, id: `doc-${seq}` };
        rows.set(saved.id, saved);
        return saved;
      }),
      delete: jest.fn(async (where: { id: { value: string[] } }) => {
        for (const id of where.id.value) rows.delete(id);
      }),
    };
  }

  function fakeFindingsRepo() {
    const rows: Record<string, unknown>[] = [];
    return {
      rows,
      insert: jest.fn(async (entity: Record<string, unknown>) => {
        rows.push(entity);
      }),
      delete: jest.fn(async (where: { documentId: { value: string[] } }) => {
        const ids = new Set(where.documentId.value);
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (ids.has(rows[i].documentId as string)) rows.splice(i, 1);
        }
      }),
    };
  }

  function buildAdapter() {
    const registry = new PdfParserRegistry();
    registry.register(new KauhCbcParser());
    const patients = fakePatientsService();
    const documents = fakeDocumentsRepo();
    const findings = fakeFindingsRepo();
    const adapter = new PdfAdapter(
      patients as never,
      registry,
      documents as never,
      findings as never,
    );
    return { adapter, patients, documents, findings };
  }

  it('resolves the patient by facility+MRN and persists ~25 findings', async () => {
    const { adapter, patients, documents, findings } = buildAdapter();

    const report = await adapter.ingest(pdfBuffer, 'kauh_cbc_pdf');

    expect(patients.getByFacilityMrn).toHaveBeenCalledWith(
      'King Abdulaziz University Hospital',
      '2016-044891',
    );
    expect(report.received).toBe(26);
    expect(report.persisted).toBe(26);
    expect(documents.rows.size).toBe(1);
    expect(findings.rows).toHaveLength(26);
  });

  it('replaces rather than duplicates when the same document is re-ingested', async () => {
    const { adapter, documents, findings } = buildAdapter();

    await adapter.ingest(pdfBuffer, 'kauh_cbc_pdf');
    await adapter.ingest(pdfBuffer, 'kauh_cbc_pdf');

    expect(documents.rows.size).toBe(1);
    expect(findings.rows).toHaveLength(26);
  });
});
