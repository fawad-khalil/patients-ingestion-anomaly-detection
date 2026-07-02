import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import * as sax from 'sax';
import { PatientsService } from '../../patients/patients.service';
import {
  CaptureMethod,
  Observation,
  ObservationKind,
} from '../../timeline/entities/observation.entity';
import {
  emptyReport,
  IngestionDrop,
  IngestionReport,
} from '../ingestion.report';
import { dedupeKey } from '../normalizers/dedupe';
import { parseToUtc } from '../normalizers/time';
import { spo2FractionToPercent } from '../normalizers/units';
import {
  DEVICE_SOURCE_MAP,
  QUANTITY_KINDS,
  RECORD_KIND_MAP,
  SLEEP_STAGE_MAP,
} from './apple-health.record-map';

/** Apple Health exports are inherently single-user; this dataset has one patient (I1). */
const PATIENT_INTERNAL_ID = 'VTR-00471';

export interface ParsedAppleHealthRecord {
  kind: ObservationKind;
  effectiveTime: Date;
  valueNumeric: number;
  valueSecondary: null;
  unit: string;
  source: string;
  sourceDevice: string;
  raw: Record<string, unknown>;
  qualityFlags: Record<string, unknown> | null;
}

export interface ParsedAppleHealth {
  records: ParsedAppleHealthRecord[];
  warnings: string[];
  drops: IngestionDrop[];
}

/** Extracts the friendly device model ("Apple Watch") from Apple's `<<HKDevice: ..., name:X, ...>>` string. */
function deviceNameFrom(deviceAttr: string | undefined): string | null {
  if (!deviceAttr) return null;
  const match = deviceAttr.match(/name:([^,]+),/);
  return match ? match[1].trim() : null;
}

/** `sourceName` -> platform source + friendly device (catalog P1/P2); falls back gracefully for unmapped devices. */
function resolveProvenance(
  sourceName: string,
  deviceAttr: string | undefined,
): { source: string; sourceDevice: string } {
  const known = DEVICE_SOURCE_MAP[sourceName];
  if (known) return { source: known.source, sourceDevice: known.device };
  return {
    source: sourceName,
    sourceDevice: deviceNameFrom(deviceAttr) ?? sourceName,
  };
}

function unitFor(kind: ObservationKind): string {
  switch (kind) {
    case ObservationKind.HeartRate:
      return 'bpm';
    case ObservationKind.Spo2:
      return '%';
    case ObservationKind.Steps:
      return 'count';
    case ObservationKind.Hrv:
      return 'ms';
    default:
      return '';
  }
}

/**
 * Streaming SAX parse of the Apple Health export (catalog D1-D3, M1-M2, P1-P2, U2, T3).
 * Pure and synchronous for testability; emits records in file-encounter order —
 * ordering (D2) is a query-time concern, not something the parser enforces.
 */
export function parseAppleHealthXml(xml: string): ParsedAppleHealth {
  const records: ParsedAppleHealthRecord[] = [];
  const warnings: string[] = [];
  const drops: IngestionDrop[] = [];

  let current: {
    attrs: Record<string, string>;
    metadata: Record<string, string>;
  } | null = null;

  const parser = sax.parser(true, { trim: false });

  parser.onerror = (err) => {
    throw err;
  };

  parser.onopentag = (tag) => {
    const attributes = tag.attributes as Record<string, string>;
    if (tag.name === 'Record') {
      current = { attrs: attributes, metadata: {} };
    } else if (tag.name === 'MetadataEntry' && current) {
      current.metadata[attributes.key] = attributes.value;
    }
  };

  parser.onclosetag = (tagName) => {
    if (tagName !== 'Record' || !current) return;
    const { attrs, metadata } = current;
    current = null;

    const kind = RECORD_KIND_MAP[attrs.type];
    if (!kind) return; // Unmapped record type — ignored, not this commit's scope.

    const effectiveTime = parseToUtc(attrs.startDate);
    const { source, sourceDevice } = resolveProvenance(
      attrs.sourceName,
      attrs.device,
    );
    const raw = {
      ...attrs,
      motionContext: metadata.HKMetadataKeyHeartRateMotionContext ?? null,
    };

    if (QUANTITY_KINDS.has(kind)) {
      const rawValue = attrs.value ?? '';
      if (rawValue.trim() === '') {
        // M1: never coerce an empty reading to 0 — drop with a warning instead.
        const reason =
          `${kind} record at ${effectiveTime.toISOString()} (${source}/${sourceDevice}) ` +
          'dropped: empty value, never coerced to 0';
        drops.push({ reason, record: raw });
        warnings.push(reason);
        return;
      }

      const valueNumeric =
        kind === ObservationKind.Spo2
          ? spo2FractionToPercent(Number(rawValue))
          : Number(rawValue);

      // P2: the iPhone's 6h step aggregate overlaps Watch hourly buckets — kept, flagged.
      const qualityFlags =
        kind === ObservationKind.Steps && source === 'iphone'
          ? { overlapping: true }
          : null;

      records.push({
        kind,
        effectiveTime,
        valueNumeric,
        valueSecondary: null,
        unit: unitFor(kind),
        source,
        sourceDevice,
        raw,
        qualityFlags,
      });
      return;
    }

    // Sleep: one row per staged interval; duration recovers the interval, gaps stay gaps (M2).
    const stage = SLEEP_STAGE_MAP[attrs.value];
    if (!stage) return;
    const endTime = parseToUtc(attrs.endDate);
    const durationMinutes =
      (endTime.getTime() - effectiveTime.getTime()) / 60000;

    records.push({
      kind,
      effectiveTime,
      valueNumeric: durationMinutes,
      valueSecondary: null,
      unit: 'min',
      source,
      sourceDevice,
      raw: { ...raw, stage },
      qualityFlags: null,
    });
  };

  parser.write(xml).close();

  return { records, warnings, drops };
}

/** Collapses in-batch duplicate dedupeKeys (D1/D3), keeping the first occurrence. */
function collapseByDedupeKey(records: ParsedAppleHealthRecord[]): {
  unique: (ParsedAppleHealthRecord & { dedupeKey: string })[];
  duplicates: number;
} {
  const byKey = new Map<
    string,
    ParsedAppleHealthRecord & { dedupeKey: string }
  >();
  let duplicates = 0;
  for (const record of records) {
    const key = dedupeKey(
      record.kind,
      record.effectiveTime,
      record.source,
      record.sourceDevice,
    );
    if (byKey.has(key)) {
      duplicates += 1;
      continue;
    }
    byKey.set(key, { ...record, dedupeKey: key });
  }
  return { unique: [...byKey.values()], duplicates };
}

/**
 * Ingests the Apple Health export into Observations. Idempotent on dedupeKey,
 * like the rest of the ingestion pipeline — re-running converges instead of
 * duplicating, so the out-of-order trailing block (D2) is order-independent.
 */
@Injectable()
export class AppleHealthAdapter {
  constructor(
    private readonly patients: PatientsService,
    @InjectRepository(Observation)
    private readonly observations: Repository<Observation>,
  ) {}

  async ingest(input: unknown): Promise<IngestionReport> {
    const report = emptyReport('apple_health');
    const parsed = parseAppleHealthXml(input as string);
    const patient = await this.patients.getByInternalId(PATIENT_INTERNAL_ID);

    report.warnings.push(...parsed.warnings);
    report.drops.push(...parsed.drops);

    const { unique, duplicates } = collapseByDedupeKey(parsed.records);
    report.received = parsed.records.length;
    report.duplicates = duplicates;

    for (const row of unique) {
      await this.observations.upsert(
        {
          patientId: patient.id,
          kind: row.kind,
          valueNumeric: String(row.valueNumeric),
          valueSecondary: null,
          unit: row.unit,
          effectiveTime: row.effectiveTime,
          source: row.source,
          sourceDevice: row.sourceDevice,
          captureMethod: CaptureMethod.Wearable,
          raw: row.raw,
          dedupeKey: row.dedupeKey,
          qualityFlags: row.qualityFlags,
        } as unknown as QueryDeepPartialEntity<Observation>,
        { conflictPaths: ['dedupeKey'] },
      );
      report.persisted += 1;
    }

    return report;
  }
}
