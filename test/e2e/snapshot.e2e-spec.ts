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

const ROOT = join(__dirname, '../..');

describe('GET /patients/:id/snapshot (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    // Start from a clean slate so this suite is rerunnable: re-ingesting the
    // profile a second time against a DB that already has medication events
    // referencing the (deleted-and-reinserted) schedule violates a FK — a
    // pre-existing idempotency gap in ReferenceService.replaceForPatient, not
    // something this commit's scope covers fixing.
    const dataSource = app.get(DataSource);
    await dataSource.query(
      'TRUNCATE TABLE "medication_event", "symptom", "document_finding", "clinical_document", "observation", "allergy", "care_team_member", "condition", "medication_schedule", "patient_identifier", "patient" CASCADE',
    );

    // Dependency order: profile first (creates the patient, identity map, and
    // medication schedule every other adapter resolves against).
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
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns all five sections with the documented shape', async () => {
    const res = await request(app.getHttpServer())
      .get('/patients/VTR-00471/snapshot')
      .expect(200);

    expect(res.body.patient).toBeDefined();
    expect(res.body.latestVitals).toBeDefined();
    expect(res.body.medicationAdherence).toBeDefined();
    expect(res.body.symptoms).toBeDefined();
    expect(res.body.clinicalFindings).toBeDefined();
    // watchList is populated by the anomaly engine (commit 11) — see
    // test/e2e/anomalies.e2e-spec.ts for the detailed assertions.
    expect(Array.isArray(res.body.watchList)).toBe(true);
    expect(res.body.watchList.length).toBeGreaterThan(0);
    expect(res.body.watchList[0].category).toBe('correlation');

    expect(res.body.patient.id).toBe('VTR-00471');
    expect(res.body.patient.age).toBe(55);
    expect(res.body.patient.conditions).toHaveLength(3);
  });

  it('latestVitals BP is 171/101 from manual at 19:00, with provenance', async () => {
    const res = await request(app.getHttpServer()).get(
      '/patients/VTR-00471/snapshot',
    );

    const bp = res.body.latestVitals.find(
      (v: { kind: string }) => v.kind === 'blood_pressure',
    );
    expect(bp).toMatchObject({
      value: '171/101',
      source: 'manual',
      captureMethod: 'self_reported',
      effectiveTime: '2026-04-09T19:00:00.000Z',
    });
  });

  it('Amlodipine adherence shows the 04-09 delay; PRN meds are excluded', async () => {
    const res = await request(app.getHttpServer()).get(
      '/patients/VTR-00471/snapshot',
    );

    const perMedication = res.body.medicationAdherence.perMedication as {
      name: string;
      expectedDoses: number;
      takenDoses: number;
      delayed: string[];
    }[];

    const amlodipine = perMedication.find((m) => m.name === 'Amlodipine');
    expect(amlodipine).toMatchObject({ expectedDoses: 2, takenDoses: 2 });
    expect(amlodipine?.delayed).toContain(
      '2026-04-09 dose taken 11:45 vs 08:00',
    );

    expect(perMedication.some((m) => m.name.includes('Salbutamol'))).toBe(
      false,
    );
  });

  it('clinicalFindings includes renal + echo + CBC items', async () => {
    const res = await request(app.getHttpServer()).get(
      '/patients/VTR-00471/snapshot',
    );

    const reportTypes = new Set(
      res.body.clinicalFindings.map(
        (f: { document: { reportType: string } }) => f.document.reportType,
      ),
    );
    expect(reportTypes.has('renal_ultrasound')).toBe(true);
    expect(reportTypes.has('echocardiogram')).toBe(true);
    expect(reportTypes.has('cbc')).toBe(true);
  });
});
