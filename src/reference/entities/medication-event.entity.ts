import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';
import { CaptureMethod } from '../../timeline/entities/observation.entity';
import { MedicationSchedule } from './medication-schedule.entity';

/**
 * A dose actually taken or an inhaler use. Matched to a MedicationSchedule by
 * name+dose where possible (scheduleId null when unmatched — we don't invent
 * doses). dedupeKey keeps re-ingestion of manual entries idempotent.
 */
@Entity('medication_event')
export class MedicationEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column({ type: 'uuid', nullable: true })
  scheduleId: string | null;

  @ManyToOne(() => MedicationSchedule, { nullable: true })
  @JoinColumn({ name: 'scheduleId' })
  schedule: MedicationSchedule | null;

  @Column()
  medicationName: string;

  @Column({ type: 'varchar', nullable: true })
  dose: string | null;

  /** UTC instant the dose was taken. */
  @Column({ type: 'timestamptz' })
  effectiveTime: Date;

  /** e.g. inhaler puffs. */
  @Column({ type: 'numeric', nullable: true })
  quantity: string | null;

  @Column()
  source: string;

  @Column({ type: 'enum', enum: CaptureMethod })
  captureMethod: CaptureMethod;

  @Column({ unique: true })
  dedupeKey: string;

  @Column({ type: 'jsonb' })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
