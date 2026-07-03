import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientsModule } from '../patients/patients.module';
import { ReferenceModule } from '../reference/reference.module';
import { AnomaliesModule } from '../anomalies/anomalies.module';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { ClinicalDocument } from '../timeline/entities/clinical-document.entity';
import { DocumentFinding } from '../timeline/entities/document-finding.entity';
import { Observation } from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { SnapshotController } from './snapshot.controller';
import { SnapshotService } from './snapshot.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Observation,
      Symptom,
      MedicationEvent,
      ClinicalDocument,
      DocumentFinding,
    ]),
    PatientsModule,
    ReferenceModule,
    AnomaliesModule,
  ],
  controllers: [SnapshotController],
  providers: [SnapshotService],
})
export class SnapshotModule {}
