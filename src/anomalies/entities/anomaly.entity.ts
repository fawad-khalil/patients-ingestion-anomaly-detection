import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';

/**
 * A detected anomaly surfaced in the snapshot watchList. Correlated items group
 * co-occurring signals via relatedObservationIds; severity + priorityScore drive
 * ranking (catalog C1 acute-hypertensive episode is the headline correlation).
 */
@Entity('anomaly')
@Index(['patientId'])
export class Anomaly {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  /** threshold | adherence | trend | document_finding | correlation */
  @Column()
  category: string;

  /** critical | high | moderate | info */
  @Column()
  severity: string;

  @Column({ type: 'numeric' })
  priorityScore: string;

  @Column()
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  effectiveTime: Date | null;

  /** Ids of observations/findings grouped into this (possibly correlated) item. */
  @Column({ type: 'jsonb', nullable: true })
  relatedObservationIds: unknown;

  @Column({ type: 'jsonb', nullable: true })
  evidence: unknown;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
