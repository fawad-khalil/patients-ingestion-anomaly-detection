import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { Observation } from '../timeline/entities/observation.entity';
import { AdapterRegistry } from './adapter-registry';
import { CanonicalRecord } from './source-adapter.interface';
import { dedupeKey } from './normalizers/dedupe';
import { emptyReport, IngestionReport } from './ingestion.report';

/**
 * Orchestrates one ingestion run: adapter → normalize (dedupeKey) → dedup →
 * upsert. Upserts are idempotent on dedupeKey, so re-running a source or
 * ingesting out-of-order files (D2) converges instead of duplicating.
 */
@Injectable()
export class IngestionService {
  constructor(
    private readonly registry: AdapterRegistry,
    @InjectRepository(Observation)
    private readonly observations: Repository<Observation>,
  ) {}

  async ingest(source: string, input: unknown): Promise<IngestionReport> {
    const report = emptyReport(source);

    const adapter = this.registry.get(source);
    if (!adapter) {
      report.warnings.push(`No adapter registered for source "${source}"`);
      return report;
    }

    let records: CanonicalRecord[];
    try {
      records = adapter.parse(input);
    } catch (err) {
      report.drops.push({
        reason: `parse failed: ${(err as Error).message}`,
        record: input,
      });
      return report;
    }
    report.received = records.length;

    // Collapse in-batch duplicates by natural key; keep the first occurrence.
    const byKey = new Map<string, CanonicalRecord & { dedupeKey: string }>();
    for (const record of records) {
      const key = dedupeKey(
        record.kind,
        record.effectiveTime,
        record.source,
        record.sourceDevice,
      );
      if (byKey.has(key)) {
        report.duplicates += 1;
        continue;
      }
      byKey.set(key, { ...record, dedupeKey: key });
    }

    for (const record of byKey.values()) {
      await this.observations.upsert(this.toEntity(record), {
        conflictPaths: ['dedupeKey'],
      });
      report.persisted += 1;
    }

    return report;
  }

  private toEntity(
    record: CanonicalRecord & { dedupeKey: string },
  ): QueryDeepPartialEntity<Observation> {
    return {
      patientId: record.patientId,
      kind: record.kind,
      valueNumeric:
        record.valueNumeric === null ? null : String(record.valueNumeric),
      valueSecondary:
        record.valueSecondary === null ? null : String(record.valueSecondary),
      unit: record.unit,
      effectiveTime: record.effectiveTime,
      source: record.source,
      sourceDevice: record.sourceDevice,
      captureMethod: record.captureMethod,
      raw: record.raw,
      dedupeKey: record.dedupeKey,
      qualityFlags: record.qualityFlags ?? null,
    } as unknown as QueryDeepPartialEntity<Observation>;
  }
}
