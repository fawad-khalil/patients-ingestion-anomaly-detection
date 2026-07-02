import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ParsedIdentifier,
  ParsedPatient,
} from '../ingestion/adapters/profile.adapter';
import { Patient } from './entities/patient.entity';
import { PatientIdentifier } from './entities/patient-identifier.entity';

/**
 * Owns the anchor Patient and its cross-facility identity map (catalog I1).
 * Every source attaches to this internal id (VTR-00471) via patient_identifier
 * rather than trusting a facility MRN.
 */
@Injectable()
export class PatientsService {
  constructor(
    @InjectRepository(Patient)
    private readonly patients: Repository<Patient>,
    @InjectRepository(PatientIdentifier)
    private readonly identifiers: Repository<PatientIdentifier>,
  ) {}

  /** Upsert the patient (by internalId) and seed its facility MRNs. Idempotent. */
  async upsertFromProfile(
    patient: ParsedPatient,
    identifiers: ParsedIdentifier[],
  ): Promise<Patient> {
    await this.patients.upsert(patient, { conflictPaths: ['internalId'] });
    const saved = await this.patients.findOneByOrFail({
      internalId: patient.internalId,
    });

    for (const identifier of identifiers) {
      await this.identifiers.upsert(
        {
          patientId: saved.id,
          facility: identifier.facility,
          mrn: identifier.mrn,
        },
        { conflictPaths: ['facility', 'mrn'] },
      );
    }

    return saved;
  }

  /** Resolves the anchor Patient by its internal id (e.g. VTR-00471). */
  async getByInternalId(internalId: string): Promise<Patient> {
    return this.patients.findOneByOrFail({ internalId });
  }

  /** Resolves the anchor Patient via the identity map (facility MRN -> internal id). */
  async getByFacilityMrn(facility: string, mrn: string): Promise<Patient> {
    const identifier = await this.identifiers.findOneByOrFail({
      facility,
      mrn,
    });
    return this.patients.findOneByOrFail({ id: identifier.patientId });
  }
}
