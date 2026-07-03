import { readFileSync } from 'fs';
import { join } from 'path';
import { PdfLayout } from '../../src/ingestion/pdf/pdf-text';
import {
  KauhChestXrayParser,
  parseKauhChestXray,
} from '../../src/ingestion/pdf/parsers/kauh-chest-xray.parser';
import { ParsedPdfDocument } from '../../src/ingestion/pdf/parser-registry';
import { ImageReportAdapter } from '../../src/ingestion/adapters/image-report.adapter';

const transcription = readFileSync(
  join(__dirname, '../../data/transcriptions/kauh-chest-xray.txt'),
  'utf-8',
);
const layout: PdfLayout = { rawText: transcription, rows: [] };

describe('parseKauhChestXray', () => {
  let parsed: ParsedPdfDocument;

  beforeAll(() => {
    parsed = parseKauhChestXray(layout);
  });

  it('captures facility, report type, MRN, and true effectiveTime (test date)', () => {
    expect(parsed.facility).toBe('King Abdulaziz University Hospital');
    expect(parsed.reportType).toBe('chest_xray');
    expect(parsed.mrn).toBe('2016-044891');
    expect(parsed.effectiveTime.toISOString()).toBe('2026-03-30T00:00:00.000Z');
  });

  it('parses with no warnings from the clean transcription', () => {
    expect(parsed.warnings).toHaveLength(0);
  });

  it('captures CTR 0.54 with the prior value recorded, and no invented reference range', () => {
    const ctr = parsed.findings.find((f) => f.name.includes('CTR'));
    expect(ctr).toMatchObject({
      findingType: 'measurement',
      valueNumeric: 0.54,
      referenceText: 'previously 0.52',
      referenceLow: null,
      referenceHigh: null,
    });
  });

  it('captures cardiomegaly and peribronchial thickening as discrete impression findings', () => {
    const impressions = parsed.findings.filter(
      (f) => f.findingType === 'finding',
    );
    expect(impressions).toHaveLength(4);

    const cardiomegaly = impressions.find((f) =>
      f.text?.includes('cardiomegaly'),
    );
    expect(cardiomegaly?.text).toContain('slightly progressed');
    expect(cardiomegaly?.significance).toBe('abnormal');

    const peribronchial = impressions.find((f) =>
      f.text?.includes('peribronchial thickening'),
    );
    expect(peribronchial?.significance).toBe('abnormal');

    const aorta = impressions.find((f) => f.text?.includes('aortic unfolding'));
    expect(aorta).toBeDefined();

    const noAcute = impressions.find((f) =>
      f.text?.includes('No acute cardiopulmonary process'),
    );
    expect(noAcute?.significance).toBeNull();
  });
});

describe('KauhChestXrayParser.matches', () => {
  it('detects the KAUH chest X-ray transcription via letterhead and section headings', () => {
    const parser = new KauhChestXrayParser();
    expect(parser.matches(layout)).toBe(true);
  });

  it('does not match an unrelated layout', () => {
    const parser = new KauhChestXrayParser();
    expect(
      parser.matches({ rawText: 'Some other hospital report', rows: [] }),
    ).toBe(false);
  });
});

describe('ImageReportAdapter.ingest', () => {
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
        rows.set(saved.id as string, saved);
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
    const patients = fakePatientsService();
    const documents = fakeDocumentsRepo();
    const findings = fakeFindingsRepo();
    const adapter = new ImageReportAdapter(
      patients as never,
      new KauhChestXrayParser(),
      documents as never,
      findings as never,
    );
    return { adapter, patients, documents, findings };
  }

  it('resolves the patient by facility+MRN and persists the CTR + impression findings', async () => {
    const { adapter, patients, documents, findings } = buildAdapter();

    const report = await adapter.ingest(transcription, 'kauh_chest_xray_photo');

    expect(patients.getByFacilityMrn).toHaveBeenCalledWith(
      'King Abdulaziz University Hospital',
      '2016-044891',
    );
    expect(report.received).toBe(5);
    expect(report.persisted).toBe(5);
    expect(documents.rows.size).toBe(1);
    expect(findings.rows).toHaveLength(5);
  });

  it('records captureMethod=imaging and raw.extraction=manual_transcription on the document', async () => {
    const { adapter, documents } = buildAdapter();

    await adapter.ingest(transcription, 'kauh_chest_xray_photo');

    const [document] = [...documents.rows.values()];
    expect(document.captureMethod).toBe('imaging');
    expect(document.raw).toMatchObject({ extraction: 'manual_transcription' });
  });

  it('replaces rather than duplicates when the same document is re-ingested', async () => {
    const { adapter, documents, findings } = buildAdapter();

    await adapter.ingest(transcription, 'kauh_chest_xray_photo');
    await adapter.ingest(transcription, 'kauh_chest_xray_photo');

    expect(documents.rows.size).toBe(1);
    expect(findings.rows).toHaveLength(5);
  });
});
