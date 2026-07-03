import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { ingestAll, PATIENT_INTERNAL_ID } from '../../scripts/lib/ingest-all';

describe('Full pipeline (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    await ingestAll(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('ingesting all seven sources populates a full five-section snapshot', async () => {
    const res = await request(app.getHttpServer())
      .get(`/patients/${PATIENT_INTERNAL_ID}/snapshot`)
      .expect(200);

    expect(res.body.patient?.id).toBe(PATIENT_INTERNAL_ID);
    expect(res.body.latestVitals.length).toBeGreaterThan(0);
    expect(res.body.medicationAdherence.perMedication.length).toBeGreaterThan(
      0,
    );
    expect(res.body.symptoms.length).toBeGreaterThan(0);
    expect(res.body.clinicalFindings.length).toBeGreaterThan(0);
  });

  it('the anomaly engine populates a ranked watchList topped by the correlated item', async () => {
    const res = await request(app.getHttpServer()).get(
      `/patients/${PATIENT_INTERNAL_ID}/snapshot`,
    );

    const { watchList } = res.body as {
      watchList: { category: string; priorityScore: number }[];
    };
    expect(watchList.length).toBeGreaterThan(0);
    expect(watchList[0].category).toBe('correlation');

    const scores = watchList.map((w) => w.priorityScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});
