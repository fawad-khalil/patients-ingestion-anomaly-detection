import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Condition } from '../reference/entities/condition.entity';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { MedicationSchedule } from '../reference/entities/medication-schedule.entity';
import { ReferenceService } from '../reference/reference.service';
import { PatientsService } from '../patients/patients.service';
import { Patient } from '../patients/entities/patient.entity';
import {
  Observation,
  ObservationKind,
} from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { DocumentFinding } from '../timeline/entities/document-finding.entity';
import {
  ClinicalFindingDto,
  ConditionSummaryDto,
  LatestVitalDto,
  MedicationAdherenceDto,
  MedicationAdherenceEntryDto,
  PatientSummaryDto,
  SnapshotDto,
  SymptomDto,
} from './dto/snapshot.dto';

const WINDOW_HOURS = 48;
/** Doses taken within this many minutes of the scheduled time count as on-time. */
const TOLERANCE_MINUTES = 30;

/** Birthday-aware age, computed against real wall-clock "now" (not the historical data window). */
export function computeAge(
  dateOfBirth: string | null,
  asOf: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  let age = asOf.getUTCFullYear() - dob.getUTCFullYear();
  const hadBirthdayThisYear =
    asOf.getUTCMonth() > dob.getUTCMonth() ||
    (asOf.getUTCMonth() === dob.getUTCMonth() &&
      asOf.getUTCDate() >= dob.getUTCDate());
  if (!hadBirthdayThisYear) age -= 1;
  return age;
}

export function buildPatientSummary(
  patient: Patient,
  conditions: Condition[],
): PatientSummaryDto {
  const conditionSummaries: ConditionSummaryDto[] = conditions.map((c) => ({
    name: c.name,
    icd10: c.icd10,
    status: c.status,
    severity: c.severity,
  }));

  return {
    id: patient.internalId,
    name: patient.name,
    age: computeAge(patient.dateOfBirth),
    conditions: conditionSummaries,
  };
}

/** "171/101" for two-valued kinds (blood_pressure); just the number otherwise. */
export function formatVitalValue(observation: Observation): string {
  return observation.valueSecondary !== null
    ? `${observation.valueNumeric}/${observation.valueSecondary}`
    : `${observation.valueNumeric}`;
}

/** Most recent Observation per kind, each with full provenance. */
export function buildLatestVitals(
  observations: Observation[],
): LatestVitalDto[] {
  const latestByKind = new Map<ObservationKind, Observation>();
  for (const observation of observations) {
    const current = latestByKind.get(observation.kind);
    if (!current || observation.effectiveTime > current.effectiveTime) {
      latestByKind.set(observation.kind, observation);
    }
  }

  return [...latestByKind.values()].map((o) => ({
    kind: o.kind,
    value: formatVitalValue(o),
    unit: o.unit,
    effectiveTime: o.effectiveTime,
    source: o.source,
    captureMethod: o.captureMethod,
  }));
}

/**
 * The 48h adherence window is anchored to the most recent timeline activity
 * (not document dates, which are always old background data in this dataset),
 * so the snapshot is reproducible regardless of wall-clock run time.
 */
export function latestDataTimestamp(
  observations: Observation[],
  symptoms: Symptom[],
  medicationEvents: MedicationEvent[],
): Date {
  const times = [
    ...observations.map((o) => o.effectiveTime),
    ...symptoms.map((s) => s.effectiveTime),
    ...medicationEvents.map((e) => e.effectiveTime),
  ];
  if (times.length === 0) return new Date();
  return new Date(Math.max(...times.map((t) => t.getTime())));
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function utcDateString(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Raw UTC hour:minute digits — see commit 05's tzAmbiguous decision (catalog T1). */
function utcTimeString(date: Date): string {
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function utcDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Every UTC calendar date the window touches, inclusive. */
function enumerateDates(start: Date, end: Date): Date[] {
  const dates: Date[] = [];
  let cursor = utcDateOnly(start);
  const last = utcDateOnly(end);
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/**
 * Expected-vs-actual for one non-PRN schedule. Candidate dose instants are
 * built from the schedule's Riyadh-labeled HH:MM as literal UTC digits (not
 * timezone-shifted) because the matched MedicationEvents carry the same
 * digit-preserving, unshifted timestamps (commit 05's tzAmbiguous decision) —
 * comparing raw digits on both sides is the correct comparison here.
 */
function buildAdherenceForSchedule(
  schedule: MedicationSchedule,
  medicationEvents: MedicationEvent[],
  windowStart: Date,
  windowEnd: Date,
): MedicationAdherenceEntryDto {
  const eventsByDate = new Map<string, MedicationEvent[]>();
  for (const event of medicationEvents) {
    if (event.scheduleId !== schedule.id) continue;
    const key = utcDateString(event.effectiveTime);
    const bucket = eventsByDate.get(key) ?? [];
    bucket.push(event);
    eventsByDate.set(key, bucket);
  }

  const candidatesByDate = new Map<string, Date[]>();
  for (const date of enumerateDates(windowStart, windowEnd)) {
    const dateKey = utcDateString(date);
    for (const time of schedule.scheduledTimes) {
      const candidate = new Date(`${dateKey}T${time}:00.000Z`);
      if (candidate < windowStart || candidate > windowEnd) continue;
      const bucket = candidatesByDate.get(dateKey) ?? [];
      bucket.push(candidate);
      candidatesByDate.set(dateKey, bucket);
    }
  }

  let expectedDoses = 0;
  let takenDoses = 0;
  const delayed: string[] = [];
  const missed: string[] = [];

  for (const [dateKey, candidates] of candidatesByDate) {
    candidates.sort((a, b) => a.getTime() - b.getTime());
    const dayEvents = [...(eventsByDate.get(dateKey) ?? [])].sort(
      (a, b) => a.effectiveTime.getTime() - b.effectiveTime.getTime(),
    );

    candidates.forEach((candidate, index) => {
      expectedDoses += 1;
      const event = dayEvents[index];
      if (!event) {
        missed.push(
          `${dateKey} dose missed (expected ${utcTimeString(candidate)})`,
        );
        return;
      }

      takenDoses += 1;
      const diffMinutes =
        Math.abs(event.effectiveTime.getTime() - candidate.getTime()) / 60000;
      if (diffMinutes > TOLERANCE_MINUTES) {
        delayed.push(
          `${dateKey} dose taken ${utcTimeString(event.effectiveTime)} vs ${utcTimeString(candidate)}`,
        );
      }
    });
  }

  return { name: schedule.name, expectedDoses, takenDoses, delayed, missed };
}

/** Expected-vs-actual over the 48h window for every non-PRN schedule. PRN meds are excluded. */
export function buildMedicationAdherence(
  schedules: MedicationSchedule[],
  medicationEvents: MedicationEvent[],
  windowStart: Date,
  windowEnd: Date,
): MedicationAdherenceDto {
  const perMedication = schedules
    .filter((schedule) => !schedule.isPrn)
    .map((schedule) =>
      buildAdherenceForSchedule(
        schedule,
        medicationEvents,
        windowStart,
        windowEnd,
      ),
    );

  return { windowHours: WINDOW_HOURS, perMedication };
}

function toSymptomDto(symptom: Symptom): SymptomDto {
  return {
    symptom: symptom.symptom,
    severity: symptom.severity,
    notes: symptom.notes,
    effectiveTime: symptom.effectiveTime,
    source: symptom.source,
  };
}

/** Narrative impressions flagged abnormal rank above out-of-range measurements. */
function findingRank(finding: DocumentFinding): number {
  return finding.significance === 'abnormal' ? 0 : 1;
}

/**
 * Curated to the clinically actionable subset (abnormal impressions +
 * out-of-range measurements) so the top of the list is the actionable part —
 * not every row extracted from every document.
 */
export function buildClinicalFindings(
  findings: DocumentFinding[],
): ClinicalFindingDto[] {
  return findings
    .filter((f) => f.significance === 'abnormal' || f.outOfRange === true)
    .sort((a, b) => {
      const rankDiff = findingRank(a) - findingRank(b);
      if (rankDiff !== 0) return rankDiff;
      return (
        b.document.effectiveTime.getTime() - a.document.effectiveTime.getTime()
      );
    })
    .map((f) => ({
      name: f.name,
      valueNumeric: f.valueNumeric,
      text: f.text,
      unit: f.unit,
      referenceText: f.referenceText,
      significance: f.significance,
      outOfRange: f.outOfRange,
      document: {
        facility: f.document.facility,
        reportType: f.document.reportType,
        effectiveTime: f.document.effectiveTime,
      },
    }));
}

/**
 * Composes the five-section health snapshot (brief Q1-Q5). `watchList` stays
 * empty here — the anomaly engine (commit 11) fills it.
 */
@Injectable()
export class SnapshotService {
  constructor(
    private readonly patients: PatientsService,
    private readonly reference: ReferenceService,
    @InjectRepository(Observation)
    private readonly observations: Repository<Observation>,
    @InjectRepository(Symptom)
    private readonly symptomsRepo: Repository<Symptom>,
    @InjectRepository(MedicationEvent)
    private readonly medicationEvents: Repository<MedicationEvent>,
    @InjectRepository(DocumentFinding)
    private readonly findingsRepo: Repository<DocumentFinding>,
  ) {}

  async getSnapshot(internalId: string): Promise<SnapshotDto> {
    const patient = await this.patients.getByInternalId(internalId);

    const [
      observations,
      symptoms,
      medicationEvents,
      schedules,
      conditions,
      findings,
    ] = await Promise.all([
      this.observations.find({ where: { patientId: patient.id } }),
      this.symptomsRepo.find({
        where: { patientId: patient.id },
        order: { effectiveTime: 'ASC' },
      }),
      this.medicationEvents.find({ where: { patientId: patient.id } }),
      this.reference.getMedicationSchedules(patient.id),
      this.reference.getConditions(patient.id),
      this.findingsRepo.find({
        where: { patientId: patient.id },
        relations: ['document'],
      }),
    ]);

    const latest = latestDataTimestamp(
      observations,
      symptoms,
      medicationEvents,
    );
    const windowStart = new Date(
      latest.getTime() - WINDOW_HOURS * 60 * 60 * 1000,
    );

    return {
      patient: buildPatientSummary(patient, conditions),
      latestVitals: buildLatestVitals(observations),
      medicationAdherence: buildMedicationAdherence(
        schedules,
        medicationEvents,
        windowStart,
        latest,
      ),
      symptoms: symptoms.map(toSymptomDto),
      clinicalFindings: buildClinicalFindings(findings),
      watchList: [],
    };
  }
}
