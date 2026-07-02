import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Observation } from '../timeline/entities/observation.entity';
import { AdapterRegistry } from './adapter-registry';
import { IngestionService } from './ingestion.service';

/**
 * Wires the ingestion spine: the adapter registry, the orchestrator, and the
 * Observation repository they persist to. Per-source adapters (commits 04–09)
 * register into AdapterRegistry.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Observation])],
  providers: [AdapterRegistry, IngestionService],
  exports: [AdapterRegistry, IngestionService],
})
export class IngestionModule {}
