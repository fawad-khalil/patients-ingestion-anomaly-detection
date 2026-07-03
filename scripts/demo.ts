import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { SnapshotService } from '../src/snapshot/snapshot.service';
import { ingestAll } from './lib/ingest-all';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const { patientInternalId } = await ingestAll(app);
    const snapshot = await app
      .get(SnapshotService)
      .getSnapshot(patientInternalId);

    console.log(`=== Health snapshot: ${patientInternalId} ===`);
    console.log(JSON.stringify(snapshot, null, 2));

    console.log(`\n=== Watch list (ranked, top = most urgent) ===`);
    snapshot.watchList.forEach((item, i) => {
      const marker = i === 0 ? '>>>' : '   ';
      console.log(
        `${marker} [${item.severity.toUpperCase()}] score ${item.priorityScore} — ${item.title}`,
      );
    });
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
