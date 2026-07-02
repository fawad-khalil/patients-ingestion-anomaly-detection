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

/** The canonical timeline vocabulary. Observations are discriminated by kind. */
export enum ObservationKind {
  HeartRate = 'heart_rate',
  Spo2 = 'spo2',
  BloodPressure = 'blood_pressure',
  BloodGlucose = 'blood_glucose',
  Hrv = 'hrv',
  Steps = 'steps',
  Sleep = 'sleep',
  Respiratory = 'respiratory',
}

/** How the value was captured — part of mandatory provenance. */
export enum CaptureMethod {
  Wearable = 'wearable',
  SelfReported = 'self_reported',
  Lab = 'lab',
  Imaging = 'imaging',
}

/**
 * The heart of the model: one row per quantitative reading, all sources unified.
 * Blood pressure is a single row with two numerics (systolic/diastolic).
 * Provenance (source, captureMethod, effectiveTime) is mandatory; raw is retained
 * for audit/repro; dedupeKey makes ingestion idempotent (catalog D1/D3).
 */
@Entity('observation')
@Index(['patientId', 'kind', 'effectiveTime'])
export class Observation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column({ type: 'enum', enum: ObservationKind })
  kind: ObservationKind;

  @Column({ type: 'numeric', nullable: true })
  valueNumeric: string | null;

  @Column({ type: 'numeric', nullable: true })
  valueSecondary: string | null;

  @Column()
  unit: string;

  /** UTC instant the reading applies to. */
  @Column({ type: 'timestamptz' })
  effectiveTime: Date;

  /** apple_health | fitbit | iphone | manual | <facility>. Open-ended, so varchar. */
  @Column()
  source: string;

  @Column({ type: 'varchar', nullable: true })
  sourceDevice: string | null;

  @Column({ type: 'enum', enum: CaptureMethod })
  captureMethod: CaptureMethod;

  /** Original payload for audit/repro. */
  @Column({ type: 'jsonb' })
  raw: unknown;

  /** Natural key: kind|effectiveTime|source|device. */
  @Column({ unique: true })
  dedupeKey: string;

  /** e.g. { "tzAmbiguous": true } (catalog T1). */
  @Column({ type: 'jsonb', nullable: true })
  qualityFlags: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
