import { Injectable } from '@nestjs/common';
import { Patient } from '../../patients/entities/patient.entity';
import { PatientsService } from '../../patients/patients.service';
import { ReferenceService } from '../../reference/reference.service';

/**
 * The reference document (`patient_profile.json`) is the source of truth for
 * identity, medication schedule, and safety constraints; every other source
 * corroborates against it and attaches via the identity map (catalog I1).
 */

/** Facility -> MRN identity map (catalog I1). MRNs come from the facility records; */
/** the profile only names the managing facility, so we seed the mapping here. */
const FACILITY_MRNS: Record<string, string> = {
  'King Abdulaziz University Hospital': '2016-044891',
  'Saudi German Hospital': 'SGH-2019-077234',
  'Dr. Soliman Fakeeh Hospital': 'SFH-2005-031442',
};

export interface ParsedPatient {
  internalId: string;
  name: string;
  dateOfBirth: string | null;
  sex: string | null;
  bloodType: string | null;
  heightCm: string | null;
  weightKg: string | null;
  bmi: string | null;
  city: string | null;
  raw: Record<string, unknown>;
}

export interface ParsedCondition {
  icd10: string | null;
  name: string;
  status: string | null;
  severity: string | null;
  diagnosedDate: string | null;
  managingFacility: string | null;
  raw: Record<string, unknown>;
}

export interface ParsedMedication {
  name: string;
  dose: string | null;
  frequency: string | null;
  /** Normalized daily times (Asia/Riyadh), e.g. ['08:00', '20:00']. Empty for PRN. */
  scheduledTimes: string[];
  /** PRN ("as needed") meds are excluded from missed-dose adherence logic. */
  isPrn: boolean;
  indication: string | null;
  prescriber: string | null;
  startDate: string | null;
  raw: Record<string, unknown>;
}

export interface ParsedAllergy {
  substance: string;
  reaction: string | null;
  severity: string | null;
  raw: Record<string, unknown>;
}

export interface ParsedCareTeamMember {
  name: string;
  role: string | null;
  facility: string | null;
  nextAppointment: Date | null;
  raw: Record<string, unknown>;
}

export interface ParsedIdentifier {
  facility: string;
  mrn: string;
}

export interface ParsedProfile {
  patient: ParsedPatient;
  conditions: ParsedCondition[];
  medications: ParsedMedication[];
  allergies: ParsedAllergy[];
  careTeam: ParsedCareTeamMember[];
  identifiers: ParsedIdentifier[];
}

function numericToString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** "08:00, 20:00" -> ['08:00', '20:00']; null/"" -> []. */
function parseScheduledTimes(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * Pure transform of the raw profile JSON into canonical rows. Kept side-effect
 * free so it can be unit-tested without a database; persistence lives in the
 * services the adapter orchestrates.
 */
export function parseProfile(input: unknown): ParsedProfile {
  const p = input as Record<string, any>;
  const demo = p.demographics ?? {};

  const patient: ParsedPatient = {
    internalId: p.patient_id,
    name: demo.name,
    dateOfBirth: demo.date_of_birth ?? null,
    sex: demo.gender ?? null,
    bloodType: demo.blood_type ?? null,
    heightCm: numericToString(demo.height_cm),
    weightKg: numericToString(demo.weight_kg),
    bmi: numericToString(demo.bmi),
    city: demo.city ?? null,
    raw: demo,
  };

  const conditions: ParsedCondition[] = (p.conditions ?? []).map((c: any) => ({
    icd10: c.icd10 ?? null,
    name: c.name,
    status: c.status ?? null,
    severity: c.severity ?? null,
    diagnosedDate: c.diagnosed ?? null,
    managingFacility: c.managing_facility ?? null,
    raw: c,
  }));

  const medications: ParsedMedication[] = (p.medications ?? []).map(
    (m: any) => ({
      name: m.name,
      dose: m.dose ?? null,
      frequency: m.frequency ?? null,
      scheduledTimes: parseScheduledTimes(m.scheduled_time ?? null),
      isPrn: m.scheduled_time == null,
      indication: m.indication ?? null,
      prescriber: m.prescriber ?? null,
      startDate: m.start_date ?? null,
      raw: m,
    }),
  );

  const allergies: ParsedAllergy[] = (p.allergies ?? []).map((a: any) => ({
    substance: a.substance,
    reaction: a.reaction ?? null,
    severity: a.severity ?? null,
    raw: a,
  }));

  const careTeam: ParsedCareTeamMember[] = (p.care_team ?? []).map(
    (m: any) => ({
      name: m.name,
      role: m.specialty ?? null,
      facility: m.facility ?? null,
      nextAppointment: m.next_appointment ? new Date(m.next_appointment) : null,
      raw: m,
    }),
  );

  // One identifier per distinct managing facility that we hold an MRN for.
  const facilities = new Set<string>(
    conditions
      .map((c) => c.managingFacility)
      .filter((f): f is string => f != null),
  );
  const identifiers: ParsedIdentifier[] = [...facilities]
    .filter((facility) => facility in FACILITY_MRNS)
    .map((facility) => ({ facility, mrn: FACILITY_MRNS[facility] }));

  return { patient, conditions, medications, allergies, careTeam, identifiers };
}

/**
 * Ingests the reference profile: upserts the anchor Patient and its identity map,
 * then replaces the patient's reference data (conditions, schedule, allergies,
 * care team). Idempotent — re-running converges instead of duplicating.
 */
@Injectable()
export class ProfileAdapter {
  constructor(
    private readonly patients: PatientsService,
    private readonly reference: ReferenceService,
  ) {}

  async ingest(input: unknown): Promise<Patient> {
    const parsed = parseProfile(input);
    const patient = await this.patients.upsertFromProfile(
      parsed.patient,
      parsed.identifiers,
    );
    await this.reference.replaceForPatient(patient.id, parsed);
    return patient;
  }
}
