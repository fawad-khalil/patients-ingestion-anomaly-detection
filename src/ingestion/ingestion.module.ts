import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Observation } from '../timeline/entities/observation.entity';
import { PatientsModule } from '../patients/patients.module';
import { ReferenceModule } from '../reference/reference.module';
import { AdapterRegistry } from './adapter-registry';
import { IngestionService } from './ingestion.service';
import { ProfileAdapter } from './adapters/profile.adapter';

/**
 * Wires the ingestion spine: the adapter registry, the orchestrator, and the
 * Observation repository they persist to. Per-source adapters (commits 04–09)
 * register into AdapterRegistry.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Observation]),
    PatientsModule,
    ReferenceModule,
  ],
  providers: [AdapterRegistry, IngestionService, ProfileAdapter],
  exports: [AdapterRegistry, IngestionService, ProfileAdapter],
})
export class IngestionModule {}
