import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from './patient.entity';

/**
 * Facility -> MRN identity map (catalog I1). One patient carries a different MRN
 * at each facility (KAUH 2016-044891, SGH SGH-2019-077234, SFH SFH-2005-031442).
 */
@Entity('patient_identifier')
@Index(['facility', 'mrn'], { unique: true })
export class PatientIdentifier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, (patient) => patient.identifiers)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column()
  facility: string;

  @Column()
  mrn: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
