import {
  CaptureMethod,
  ObservationKind,
} from '../../timeline/entities/observation.entity';

export interface ConditionSummaryDto {
  name: string;
  icd10: string | null;
  status: string | null;
  severity: string | null;
}

export interface PatientSummaryDto {
  id: string;
  name: string;
  age: number | null;
  conditions: ConditionSummaryDto[];
}

/** Most recent Observation per kind, with full provenance. */
export interface LatestVitalDto {
  kind: ObservationKind;
  value: string;
  unit: string;
  effectiveTime: Date;
  source: string;
  captureMethod: CaptureMethod;
}

export interface MedicationAdherenceEntryDto {
  name: string;
  expectedDoses: number;
  takenDoses: number;
  delayed: string[];
  missed: string[];
}

export interface MedicationAdherenceDto {
  windowHours: number;
  perMedication: MedicationAdherenceEntryDto[];
}

export interface SymptomDto {
  symptom: string;
  severity: number | null;
  notes: string | null;
  effectiveTime: Date;
  source: string;
}

/** A curated (abnormal/out-of-range) finding, ranked by clinical significance. */
export interface ClinicalFindingDto {
  name: string;
  valueNumeric: string | null;
  text: string | null;
  unit: string | null;
  referenceText: string | null;
  significance: string | null;
  outOfRange: boolean | null;
  document: {
    facility: string;
    reportType: string;
    effectiveTime: Date;
  };
}

export interface SnapshotDto {
  patient: PatientSummaryDto;
  latestVitals: LatestVitalDto[];
  medicationAdherence: MedicationAdherenceDto;
  symptoms: SymptomDto[];
  clinicalFindings: ClinicalFindingDto[];
  watchList: unknown[];
}
