import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ParsedProfile } from '../ingestion/adapters/profile.adapter';
import { Allergy } from './entities/allergy.entity';
import { CareTeamMember } from './entities/care-team-member.entity';
import { Condition } from './entities/condition.entity';
import { MedicationSchedule } from './entities/medication-schedule.entity';

/**
 * Owns the patient's reference data from the profile: conditions, medication
 * schedule, allergies, and care team. These tables have no natural key, so
 * ingestion is made idempotent by clearing the patient's rows before re-inserting.
 */
@Injectable()
export class ReferenceService {
  constructor(
    @InjectRepository(Condition)
    private readonly conditions: Repository<Condition>,
    @InjectRepository(MedicationSchedule)
    private readonly medications: Repository<MedicationSchedule>,
    @InjectRepository(Allergy)
    private readonly allergies: Repository<Allergy>,
    @InjectRepository(CareTeamMember)
    private readonly careTeam: Repository<CareTeamMember>,
  ) {}

  async replaceForPatient(
    patientId: string,
    profile: ParsedProfile,
  ): Promise<void> {
    await this.conditions.delete({ patientId });
    await this.medications.delete({ patientId });
    await this.allergies.delete({ patientId });
    await this.careTeam.delete({ patientId });

    await this.conditions.insert(
      profile.conditions.map((c) => ({ ...c, patientId })),
    );
    await this.medications.insert(
      profile.medications.map((m) => ({ ...m, patientId })),
    );
    await this.allergies.insert(
      profile.allergies.map((a) => ({ ...a, patientId })),
    );
    await this.careTeam.insert(
      profile.careTeam.map((m) => ({ ...m, patientId })),
    );
  }

  /** Reads the patient's medication schedule (e.g. to match doses taken). */
  async getMedicationSchedules(
    patientId: string,
  ): Promise<MedicationSchedule[]> {
    return this.medications.find({ where: { patientId } });
  }

  /** Reads the patient's diagnosed conditions (e.g. for the snapshot summary). */
  async getConditions(patientId: string): Promise<Condition[]> {
    return this.conditions.find({ where: { patientId } });
  }

  /** Reads the patient's allergies (e.g. NSAID/asthma safety constraint, catalog C10). */
  async getAllergies(patientId: string): Promise<Allergy[]> {
    return this.allergies.find({ where: { patientId } });
  }
}
