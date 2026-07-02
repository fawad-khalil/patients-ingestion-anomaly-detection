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
 * A prescribed medication and its schedule. scheduled_time strings are parsed into
 * a list of daily HH:MM (Asia/Riyadh) so adherence can compare expected vs actual;
 * Metformin "08:00, 20:00" -> two times; PRN meds (Salbutamol) set isPrn and are
 * excluded from missed-dose logic.
 */
@Entity('medication_schedule')
export class MedicationSchedule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  dose: string | null;

  @Column({ type: 'varchar', nullable: true })
  frequency: string | null;

  /** Normalized daily times, e.g. ['08:00', '20:00']. Empty for PRN. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  scheduledTimes: string[];

  @Column({ type: 'boolean', default: false })
  isPrn: boolean;

  @Column({ type: 'varchar', nullable: true })
  indication: string | null;

  @Column({ type: 'varchar', nullable: true })
  prescriber: string | null;

  @Column({ type: 'date', nullable: true })
  startDate: string | null;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
