import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Condition } from '../reference/entities/condition.entity';
import { MedicationEvent } from '../reference/entities/medication-event.entity';
import { ReferenceService } from '../reference/reference.service';
import { PatientsService } from '../patients/patients.service';
import { Patient } from '../patients/entities/patient.entity';
import {
  Observation,
  ObservationKind,
} from '../timeline/entities/observation.entity';
import { Symptom } from '../timeline/entities/symptom.entity';
import { DocumentFinding } from '../timeline/entities/document-finding.entity';
import { formatVitalValue } from '../timeline/vital-format';
import { isClinicallyActionable } from '../timeline/finding-rules';
import { buildMedicationAdherence } from '../reference/medication-adherence';
import { AnomalyService } from '../anomalies/anomaly.service';
import {
  ClinicalFindingDto,
  ConditionSummaryDto,
  LatestVitalDto,
  PatientSummaryDto,
  SnapshotDto,
  SymptomDto,
} from './dto/snapshot.dto';

const WINDOW_HOURS = 48;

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
    .filter(isClinicallyActionable)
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
 * Composes the five-section health snapshot (brief Q1-Q5). `watchList` is
 * filled by the anomaly engine (commit 11), computed fresh from the same
 * already-fetched arrays as the other sections — no separate DB round-trip.
 */
@Injectable()
export class SnapshotService {
  constructor(
    private readonly patients: PatientsService,
    private readonly reference: ReferenceService,
    private readonly anomalies: AnomalyService,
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
      allergies,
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
      this.reference.getAllergies(patient.id),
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
      watchList: this.anomalies.detect({
        patientId: patient.id,
        observations,
        symptoms,
        medicationEvents,
        schedules,
        conditions,
        allergies,
        findings,
        windowStart,
        windowEnd: latest,
      }),
    };
  }
}
