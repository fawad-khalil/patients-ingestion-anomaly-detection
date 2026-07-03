import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { Observation } from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { ClinicalDocument } from '../timeline/entities/clinical-document.entity';
import { DocumentFinding } from '../timeline/entities/document-finding.entity';
import { PatientsModule } from '../patients/patients.module';
import { ReferenceModule } from '../reference/reference.module';
import { AdapterRegistry } from './adapter-registry';
import { IngestionService } from './ingestion.service';
import { AppleHealthAdapter } from './adapters/apple-health.adapter';
import { ManualEntriesAdapter } from './adapters/manual-entries.adapter';
import { ProfileAdapter } from './adapters/profile.adapter';
import { PdfAdapter } from './adapters/pdf.adapter';
import { ImageReportAdapter } from './adapters/image-report.adapter';
import { PdfParserRegistry } from './pdf/parser-registry';
import { KauhCbcParser } from './pdf/parsers/kauh-cbc.parser';
import { SghRenalParser } from './pdf/parsers/sgh-renal.parser';
import { FakeehEchoParser } from './pdf/parsers/fakeeh-echo.parser';
import { KauhChestXrayParser } from './pdf/parsers/kauh-chest-xray.parser';

/**
 * Wires the ingestion spine: the adapter registry, the orchestrator, and the
 * Observation repository they persist to. Per-source adapters (commits 04–09)
 * register into AdapterRegistry.
 */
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
  ],
  providers: [
    AdapterRegistry,
    IngestionService,
    ProfileAdapter,
    ManualEntriesAdapter,
    AppleHealthAdapter,
    KauhCbcParser,
    SghRenalParser,
    FakeehEchoParser,
    KauhChestXrayParser,
    {
      provide: PdfParserRegistry,
      useFactory: (
        kauhCbc: KauhCbcParser,
        sghRenal: SghRenalParser,
        fakeehEcho: FakeehEchoParser,
      ) => {
        const registry = new PdfParserRegistry();
        registry.register(kauhCbc);
        registry.register(sghRenal);
        registry.register(fakeehEcho);
        return registry;
      },
      inject: [KauhCbcParser, SghRenalParser, FakeehEchoParser],
    },
    PdfAdapter,
    ImageReportAdapter,
  ],
  exports: [
    AdapterRegistry,
    IngestionService,
    ProfileAdapter,
    ManualEntriesAdapter,
    AppleHealthAdapter,
    PdfAdapter,
    ImageReportAdapter,
  ],
})
export class IngestionModule {}
