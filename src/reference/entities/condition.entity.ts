import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';

/** A diagnosed condition from the patient profile (ICD-10, severity, facility). */
@Entity('condition')
export class Condition {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column({ type: 'varchar', nullable: true })
  icd10: string | null;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  status: string | null;

  @Column({ type: 'varchar', nullable: true })
  severity: string | null;

  @Column({ type: 'date', nullable: true })
  diagnosedDate: string | null;

  @Column({ type: 'varchar', nullable: true })
  managingFacility: string | null;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
