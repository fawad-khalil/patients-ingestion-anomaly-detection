import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PatientIdentifier } from './patient-identifier.entity';

/**
 * The anchor record. Internal id `VTR-00471` is the single identity every source
 * attaches to via the patient_identifier map, rather than trusting a facility MRN.
 */
@Entity('patient')
export class Patient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  internalId: string;

  @Column()
  name: string;

  @Column({ type: 'date', nullable: true })
  dateOfBirth: string | null;

  @Column({ type: 'varchar', nullable: true })
  sex: string | null;

  @Column({ type: 'varchar', nullable: true })
  bloodType: string | null;

  @Column({ type: 'numeric', nullable: true })
  heightCm: string | null;

  @Column({ type: 'numeric', nullable: true })
  weightKg: string | null;

  @Column({ type: 'numeric', nullable: true })
  bmi: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @OneToMany(() => PatientIdentifier, (identifier) => identifier.patient)
  identifiers: PatientIdentifier[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
