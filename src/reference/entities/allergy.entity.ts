import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';

/**
 * A patient allergy. Surfaced later as a safety constraint on care recommendations
 * (catalog C10: NSAIDs -> severe bronchospasm, with asthma history).
 */
@Entity('allergy')
export class Allergy {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column()
  substance: string;

  @Column({ type: 'varchar', nullable: true })
  reaction: string | null;

  @Column({ type: 'varchar', nullable: true })
  severity: string | null;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
