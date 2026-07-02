import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { Observation } from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { PatientsModule } from '../patients/patients.module';
import { ReferenceModule } from '../reference/reference.module';
import { AdapterRegistry } from './adapter-registry';
import { IngestionService } from './ingestion.service';
import { AppleHealthAdapter } from './adapters/apple-health.adapter';
import { ManualEntriesAdapter } from './adapters/manual-entries.adapter';
import { ProfileAdapter } from './adapters/profile.adapter';

/**
 * Wires the ingestion spine: the adapter registry, the orchestrator, and the
 * Observation repository they persist to. Per-source adapters (commits 04–09)
 * register into AdapterRegistry.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Observation, Symptom, MedicationEvent]),
    PatientsModule,
    ReferenceModule,
  ],
  providers: [
    AdapterRegistry,
    IngestionService,
    ProfileAdapter,
    ManualEntriesAdapter,
    AppleHealthAdapter,
  ],
  exports: [
    AdapterRegistry,
    IngestionService,
    ProfileAdapter,
    ManualEntriesAdapter,
    AppleHealthAdapter,
  ],
})
export class IngestionModule {}
