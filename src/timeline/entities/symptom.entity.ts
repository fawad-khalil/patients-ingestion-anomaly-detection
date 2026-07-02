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
import { CaptureMethod } from './observation.entity';

/**
 * A patient-reported symptom (headache, dizziness, chest tightness, ...).
 * Kept separate from Observation since it carries a free-text label + notes
 * rather than a quantitative reading; dedupeKey makes ingestion idempotent
 * (catalog D1/D3), qualityFlags records ambiguity (catalog T1).
 */
@Entity('symptom')
@Index(['patientId', 'effectiveTime'])
export class Symptom {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column()
  symptom: string;

  @Column({ type: 'int', nullable: true })
  severity: number | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** UTC instant the symptom was reported. */
  @Column({ type: 'timestamptz' })
  effectiveTime: Date;

  @Column()
  source: string;

  @Column({ type: 'enum', enum: CaptureMethod })
  captureMethod: CaptureMethod;

  /** Original payload for audit/repro. */
  @Column({ type: 'jsonb' })
  raw: unknown;

  /** Natural key: symptom|effectiveTime|source|null. */
  @Column({ unique: true })
  dedupeKey: string;

  /** e.g. { "tzAmbiguous": true } (catalog T1). */
  @Column({ type: 'jsonb', nullable: true })
  qualityFlags: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
