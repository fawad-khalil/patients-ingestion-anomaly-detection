import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { PatientsService } from '../../patients/patients.service';
import { MedicationEvent } from '../../reference/entities/medication-event.entity';
import { ReferenceService } from '../../reference/reference.service';
import {
  CaptureMethod,
  Observation,
  ObservationKind,
} from '../../timeline/entities/observation.entity';
import { Symptom } from '../../timeline/entities/symptom.entity';
import { emptyReport, IngestionReport } from '../ingestion.report';
import { dedupeKey } from '../normalizers/dedupe';
import { parseToUtc } from '../normalizers/time';
import { mmolToMgDl, resolveBloodPressure } from '../normalizers/units';

const SOURCE = 'manual';

interface ParsedVital {
  entryId: string;
  effectiveTime: Date;
  /** T1: entry declared its timestamp in UTC (`Z`) — implausible, flag it. */
  tzAmbiguous: boolean;
  raw: unknown;
}

export interface ParsedBloodPressure extends ParsedVital {
  systolic: number | null;
  diastolic: number | null;
}

export interface ParsedBloodGlucose extends ParsedVital {
  valueMgDl: number | null;
}

export interface ParsedMedicationCandidate extends ParsedVital {
  medicationName: string;
  dose: string | null;
  quantity: number | null;
}

export interface ParsedSymptom extends ParsedVital {
  symptom: string;
  severity: number | null;
  notes: string | null;
}

export interface ParsedManualEntries {
  patientInternalId: string;
  bloodPressure: ParsedBloodPressure[];
  bloodGlucose: ParsedBloodGlucose[];
  medicationCandidates: ParsedMedicationCandidate[];
  symptoms: ParsedSymptom[];
}

/** T1: every literal-`Z` manual timestamp is untrusted; only an explicit offset (T2, ME-012) is clean. */
export function isTzAmbiguous(rawTimestamp: string): boolean {
  return /Z$/.test(rawTimestamp);
}

/** "Amlodipine 10mg" -> { name: "Amlodipine", dose: "10mg" }. */
export function splitMedicationString(entry: string): {
  name: string;
  dose: string | null;
} {
  const match = entry
    .trim()
    .match(/^(.+?)\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml))$/i);
  if (!match) return { name: entry.trim(), dose: null };
  return { name: match[1].trim(), dose: match[2].replace(/\s+/g, '') };
}

export interface ScheduleCandidate {
  id: string;
  name: string;
  dose: string | null;
}

/**
 * Matches a taken/used medication to its schedule by name+dose (F2). Fuzzy,
 * case-insensitive substring match on name (handles "Salbutamol" ->
 * "Salbutamol Inhaler"); narrowed by exact dose when more than one schedule
 * matches the name. Returns null rather than guessing — unmatched doses are
 * never invented.
 */
export function matchMedicationToSchedule<T extends ScheduleCandidate>(
  candidate: { name: string; dose: string | null },
  schedules: T[],
): T | null {
  const name = candidate.name.toLowerCase();
  const byName = schedules.filter((s) => {
    const scheduleName = s.name.toLowerCase();
    return scheduleName.includes(name) || name.includes(scheduleName);
  });

  if (byName.length === 1) return byName[0];
  if (byName.length === 0) return null;

  if (candidate.dose) {
    const dose = candidate.dose.toLowerCase();
    const byDose = byName.filter((s) => s.dose?.toLowerCase() === dose);
    if (byDose.length === 1) return byDose[0];
  }

  return null;
}

/**
 * Pure transform of the raw manual-entries JSON into canonical rows. Kept
 * side-effect free so it can be unit-tested without a database; persistence
 * and schedule-matching (which need patient/schedule lookups) live in
 * `ManualEntriesAdapter`.
 */
export function parseManualEntries(input: unknown): ParsedManualEntries {
  const doc = input as Record<string, any>;
  const bloodPressure: ParsedBloodPressure[] = [];
  const bloodGlucose: ParsedBloodGlucose[] = [];
  const medicationCandidates: ParsedMedicationCandidate[] = [];
  const symptoms: ParsedSymptom[] = [];

  for (const entry of (doc.entries ?? []) as Record<string, any>[]) {
    const vital: ParsedVital = {
      entryId: entry.id,
      effectiveTime: parseToUtc(entry.timestamp),
      tzAmbiguous: isTzAmbiguous(entry.timestamp),
      raw: entry,
    };
    const values = entry.values ?? {};

    switch (entry.type) {
      case 'blood_pressure': {
        const { systolic, diastolic } = resolveBloodPressure(values);
        bloodPressure.push({ ...vital, systolic, diastolic });
        break;
      }
      case 'blood_glucose': {
        const valueMgDl =
          values.glucose_mg_dl !== undefined
            ? Number(values.glucose_mg_dl)
            : values.glucose_mmol_l !== undefined
              ? mmolToMgDl(Number(values.glucose_mmol_l))
              : null;
        bloodGlucose.push({ ...vital, valueMgDl });
        break;
      }
      case 'medication_taken': {
        for (const medication of (values.medications ?? []) as string[]) {
          const { name, dose } = splitMedicationString(medication);
          medicationCandidates.push({
            ...vital,
            medicationName: name,
            dose,
            quantity: null,
          });
        }
        break;
      }
      case 'inhaler_use': {
        medicationCandidates.push({
          ...vital,
          medicationName: values.medication,
          dose: null,
          quantity: values.puffs ?? null,
        });
        break;
      }
      case 'symptom': {
        symptoms.push({
          ...vital,
          symptom: values.symptom,
          severity: values.severity ?? null,
          notes: entry.notes ?? null,
        });
        break;
      }
    }
  }

  return {
    patientInternalId: doc.patient_id,
    bloodPressure,
    bloodGlucose,
    medicationCandidates,
    symptoms,
  };
}

/** Collapses in-batch duplicate dedupeKeys, keeping the first occurrence. */
function collapseByDedupeKey<T>(
  items: T[],
  keyOf: (item: T) => string,
): { unique: (T & { dedupeKey: string })[]; duplicates: number } {
  const byKey = new Map<string, T & { dedupeKey: string }>();
  let duplicates = 0;
  for (const item of items) {
    const key = keyOf(item);
    if (byKey.has(key)) {
      duplicates += 1;
      continue;
    }
    byKey.set(key, { ...item, dedupeKey: key });
  }
  return { unique: [...byKey.values()], duplicates };
}

/**
 * Ingests the patient's self-reported entries: BP/glucose become
 * Observations, symptoms become Symptom rows, medication_taken/inhaler_use
 * become MedicationEvents matched to the schedule (commit 04). Idempotent on
 * dedupeKey, like the shared IngestionService pipeline.
 */
@Injectable()
export class ManualEntriesAdapter {
  constructor(
    private readonly patients: PatientsService,
    private readonly reference: ReferenceService,
    @InjectRepository(Observation)
    private readonly observations: Repository<Observation>,
    @InjectRepository(Symptom)
    private readonly symptoms: Repository<Symptom>,
    @InjectRepository(MedicationEvent)
    private readonly medicationEvents: Repository<MedicationEvent>,
  ) {}

  async ingest(input: unknown): Promise<IngestionReport> {
    const report = emptyReport('manual_entries');
    const parsed = parseManualEntries(input);
    const patient = await this.patients.getByInternalId(
      parsed.patientInternalId,
    );
    const schedules = await this.reference.getMedicationSchedules(patient.id);

    report.received =
      parsed.bloodPressure.length +
      parsed.bloodGlucose.length +
      parsed.medicationCandidates.length +
      parsed.symptoms.length;

    const flagTz = (vital: ParsedVital, label: string) => {
      if (vital.tzAmbiguous) {
        report.warnings.push(
          `${vital.entryId} (${label} @ ${vital.effectiveTime.toISOString()}): ` +
            'declared UTC ("Z") is implausible as true UTC — stored as declared, flagged tzAmbiguous, not shifted.',
        );
      }
    };

    const { unique: bpRows, duplicates: bpDupes } = collapseByDedupeKey(
      parsed.bloodPressure,
      (v) => dedupeKey('blood_pressure', v.effectiveTime, SOURCE, null),
    );
    for (const row of bpRows) {
      flagTz(row, 'blood_pressure');
      await this.observations.upsert(
        this.toObservationEntity(
          patient.id,
          ObservationKind.BloodPressure,
          row.systolic,
          row.diastolic,
          'mmHg',
          row,
        ),
        { conflictPaths: ['dedupeKey'] },
      );
      report.persisted += 1;
    }

    const { unique: glucoseRows, duplicates: glucoseDupes } =
      collapseByDedupeKey(parsed.bloodGlucose, (v) =>
        dedupeKey('blood_glucose', v.effectiveTime, SOURCE, null),
      );
    for (const row of glucoseRows) {
      flagTz(row, 'blood_glucose');
      await this.observations.upsert(
        this.toObservationEntity(
          patient.id,
          ObservationKind.BloodGlucose,
          row.valueMgDl,
          null,
          'mg/dL',
          row,
        ),
        { conflictPaths: ['dedupeKey'] },
      );
      report.persisted += 1;
    }

    const { unique: symptomRows, duplicates: symptomDupes } =
      collapseByDedupeKey(parsed.symptoms, (v) =>
        dedupeKey(v.symptom, v.effectiveTime, SOURCE, null),
      );
    for (const row of symptomRows) {
      flagTz(row, 'symptom');
      await this.symptoms.upsert(
        {
          patientId: patient.id,
          symptom: row.symptom,
          severity: row.severity,
          notes: row.notes,
          effectiveTime: row.effectiveTime,
          source: SOURCE,
          captureMethod: CaptureMethod.SelfReported,
          raw: row.raw,
          dedupeKey: row.dedupeKey,
          qualityFlags: row.tzAmbiguous ? { tzAmbiguous: true } : null,
        } as unknown as QueryDeepPartialEntity<Symptom>,
        { conflictPaths: ['dedupeKey'] },
      );
      report.persisted += 1;
    }

    const { unique: medicationRows, duplicates: medicationDupes } =
      collapseByDedupeKey(parsed.medicationCandidates, (v) =>
        dedupeKey(v.medicationName, v.effectiveTime, SOURCE, null),
      );
    for (const row of medicationRows) {
      flagTz(row, 'medication');
      const schedule = matchMedicationToSchedule(
        { name: row.medicationName, dose: row.dose },
        schedules,
      );
      await this.medicationEvents.upsert(
        {
          patientId: patient.id,
          scheduleId: schedule?.id ?? null,
          medicationName: row.medicationName,
          dose: row.dose,
          effectiveTime: row.effectiveTime,
          quantity: row.quantity,
          source: SOURCE,
          captureMethod: CaptureMethod.SelfReported,
          raw: row.raw,
          dedupeKey: row.dedupeKey,
        } as unknown as QueryDeepPartialEntity<MedicationEvent>,
        { conflictPaths: ['dedupeKey'] },
      );
      report.persisted += 1;
    }

    report.duplicates = bpDupes + glucoseDupes + symptomDupes + medicationDupes;

    return report;
  }

  private toObservationEntity(
    patientId: string,
    kind: ObservationKind,
    valueNumeric: number | null,
    valueSecondary: number | null,
    unit: string,
    vital: ParsedVital & { dedupeKey: string },
  ): QueryDeepPartialEntity<Observation> {
    return {
      patientId,
      kind,
      valueNumeric: valueNumeric === null ? null : String(valueNumeric),
      valueSecondary: valueSecondary === null ? null : String(valueSecondary),
      unit,
      effectiveTime: vital.effectiveTime,
      source: SOURCE,
      sourceDevice: null,
      captureMethod: CaptureMethod.SelfReported,
      raw: vital.raw,
      dedupeKey: vital.dedupeKey,
      qualityFlags: vital.tzAmbiguous ? { tzAmbiguous: true } : null,
    } as unknown as QueryDeepPartialEntity<Observation>;
  }
}
