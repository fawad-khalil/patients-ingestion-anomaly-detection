import { readFileSync } from 'fs';
import { join } from 'path';
import { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProfileAdapter } from '../../src/ingestion/adapters/profile.adapter';
import { ManualEntriesAdapter } from '../../src/ingestion/adapters/manual-entries.adapter';
import { AppleHealthAdapter } from '../../src/ingestion/adapters/apple-health.adapter';
import { PdfAdapter } from '../../src/ingestion/adapters/pdf.adapter';
import { ImageReportAdapter } from '../../src/ingestion/adapters/image-report.adapter';

const ROOT = join(__dirname, '../..');

export const PATIENT_INTERNAL_ID = 'VTR-00471';

export interface IngestAllResult {
  patientInternalId: string;
}

/**
 * Resets the timeline tables and re-ingests all seven sample sources in
 * dependency order (profile first — it creates the patient every other
 * adapter looks up). Always starts from zero rows: re-running profile
 * ingestion against existing medication_event rows violates a pre-existing
 * FK constraint in ReferenceService.replaceForPatient (medication_schedule
 * deletion, see test/e2e/snapshot.e2e-spec.ts), so a full reset is what
 * makes this safe to call repeatedly in any order.
 */
export async function ingestAll(
  app: INestApplicationContext,
): Promise<IngestAllResult> {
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

  return { patientInternalId: PATIENT_INTERNAL_ID };
}
