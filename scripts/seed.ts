import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PatientsService } from '../src/patients/patients.service';
import { SnapshotService } from '../src/snapshot/snapshot.service';
import { ingestAll } from './lib/ingest-all';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  try {
    const { patientInternalId } = await ingestAll(app);
    const patient = await app
      .get(PatientsService)
      .getByInternalId(patientInternalId);

    const dataSource = app.get(DataSource);
    const [{ count }] = await dataSource.query(
      'SELECT COUNT(*) FROM "observation" WHERE "patientId" = $1',
      [patient.id],
    );
    const snapshot = await app
      .get(SnapshotService)
      .getSnapshot(patientInternalId);

    console.log(
      `Seeded ${patientInternalId}: ${count} observations, ${snapshot.watchList.length} watch-list anomalies.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
