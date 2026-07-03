import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { ProfileAdapter } from '../../src/ingestion/adapters/profile.adapter';
import { ManualEntriesAdapter } from '../../src/ingestion/adapters/manual-entries.adapter';
import { AppleHealthAdapter } from '../../src/ingestion/adapters/apple-health.adapter';
import { PdfAdapter } from '../../src/ingestion/adapters/pdf.adapter';
import { ImageReportAdapter } from '../../src/ingestion/adapters/image-report.adapter';
import { WatchListItemDto } from '../../src/snapshot/dto/snapshot.dto';

const ROOT = join(__dirname, '../..');

describe('GET /patients/:id/snapshot watchList (e2e)', () => {
  let app: INestApplication;
  let watchList: WatchListItemDto[];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    const dataSource = app.get(DataSource);
    await dataSource.query(
      'TRUNCATE TABLE "medication_event", "symptom", "document_finding", "clinical_document", "observation", "allergy", "care_team_member", "condition", "medication_schedule", "patient_identifier", "patient" CASCADE',
    );

    await app
      .get(ProfileAdapter)
      .ingest(
        JSON.parse(readFileSync(join(ROOT, 'data', 'patient_profile.json'), 'utf-8')),
      );
    await app
      .get(ManualEntriesAdapter)
      .ingest(
        JSON.parse(readFileSync(join(ROOT, 'data', 'manual_entries.json'), 'utf-8')),
      );
    await app
      .get(AppleHealthAdapter)
      .ingest(readFileSync(join(ROOT, 'data', 'wearable_export.xml'), 'utf-8'));

    const pdf = app.get(PdfAdapter);
    await pdf.ingest(
      readFileSync(join(ROOT, 'data', 'lab_cbc_kauh.pdf')),
      'lab_cbc_kauh',
    );
    await pdf.ingest(
      readFileSync(join(ROOT, 'data', 'renal_ultrasound_sgh.pdf')),
      'renal_ultrasound_sgh',
    );
    await pdf.ingest(
      readFileSync(join(ROOT, 'data', 'echocardiogram_fakeeh.pdf')),
      'echocardiogram_fakeeh',
    );

    await app
      .get(ImageReportAdapter)
      .ingest(
        readFileSync(
          join(ROOT, 'data/transcriptions/kauh-chest-xray.txt'),
          'utf-8',
        ),
        'kauh_chest_xray_transcription',
      );

    const res = await request(app.getHttpServer()).get(
      '/patients/VTR-00471/snapshot',
    );
    watchList = res.body.watchList;
  });

  afterAll(async () => {
    await app.close();
  });

  it('ranks the correlated acute-hypertensive episode first, as critical', () => {
    const top = watchList[0];
    expect(top.category).toBe('correlation');
    expect(top.severity).toBe('critical');
    expect(top.title).toMatch(/acute hypertensive episode/i);
  });

  it('folds the BP threshold breach, rising-trend, delayed-med, and resting-HR signals into the correlated item', () => {
    const top = watchList[0];
    const evidence = top.evidence as Record<string, unknown>;

    expect(evidence.bloodPressure).toBeTruthy();
    expect(evidence.bpTrend).toBeTruthy();
    expect(evidence.restingHr).toBeTruthy();
    expect((evidence.restingHr as unknown[]).length).toBeGreaterThan(0);
    expect(evidence.delayedDoses).toBeTruthy();
    expect((evidence.delayedDoses as unknown[]).length).toBeGreaterThan(0);
    expect(evidence.symptoms).toBeTruthy();
    expect((evidence.symptoms as unknown[]).length).toBeGreaterThan(0);
    expect(evidence.rescueInhaler).toBeTruthy();
    expect((evidence.rescueInhaler as unknown[]).length).toBeGreaterThan(0);
  });

  it('does not duplicate the correlated signals as separate watchList entries', () => {
    const bpThresholdEntries = watchList.filter(
      (a) => a.category === 'threshold' && a.title.startsWith('Blood pressure'),
    );
    const bpTrendEntries = watchList.filter(
      (a) => a.category === 'trend' && a.title.startsWith('BP systolic'),
    );
    const hrEntries = watchList.filter(
      (a) =>
        (a.category === 'threshold' || a.category === 'trend') &&
        /heart rate/i.test(a.title),
    );
    const delayedHypertensionEntries = watchList.filter(
      (a) => a.category === 'adherence' && /amlodipine|losartan/i.test(a.title),
    );

    expect(bpThresholdEntries).toHaveLength(0);
    expect(bpTrendEntries).toHaveLength(0);
    expect(hrEntries).toHaveLength(0);
    expect(delayedHypertensionEntries).toHaveLength(0);
  });

  it('attaches the NSAID/asthma safety constraint only to the correlated item', () => {
    const top = watchList[0];
    const evidence = top.evidence as { safetyConstraints?: unknown[] };
    expect(evidence.safetyConstraints).toBeDefined();
    expect(evidence.safetyConstraints?.length).toBeGreaterThan(0);
    expect(JSON.stringify(evidence.safetyConstraints)).toMatch(/nsaid/i);

    const others = watchList.slice(1);
    for (const item of others) {
      expect(item.evidence.safetyConstraints).toBeUndefined();
    }
  });

  it('detects the HRV decline independently of the correlated item', () => {
    const hrvTrend = watchList.find(
      (a) => a.category === 'trend' && /hrv/i.test(a.title),
    );
    expect(hrvTrend).toBeDefined();
    expect(hrvTrend?.title).toMatch(/falling/i);
  });

  it('surfaces one themed document-finding anomaly per source document', () => {
    const documentFindings = watchList.filter(
      (a) => a.category === 'document_finding',
    );
    const reportTypes = documentFindings.map(
      (a) => (a.evidence as { reportType: string }).reportType,
    );

    expect(reportTypes).toContain('renal_ultrasound');
    expect(reportTypes).toContain('echocardiogram');
    expect(reportTypes).toContain('cbc');
    expect(reportTypes).toContain('chest_xray');
  });

  it('flags SpO2 94% as moderate, not critical', () => {
    const spo2 = watchList.find(
      (a) => a.category === 'threshold' && /spo2/i.test(a.title),
    );
    expect(spo2).toBeDefined();
    expect(spo2?.severity).toBe('moderate');
  });

  it('is sorted descending by priorityScore', () => {
    const scores = watchList.map((a) => a.priorityScore);
    const sorted = [...scores].sort((a, b) => b - a);
    expect(scores).toEqual(sorted);
  });
});
