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
import { ClinicalDocument } from './clinical-document.entity';

/** Quantitative measurement or narrative impression extracted from a document. */
export enum FindingType {
  Measurement = 'measurement',
  Finding = 'finding',
}

/**
 * A single structured finding from a ClinicalDocument. Measurements carry value +
 * reference range (captured as printed, not hard-coded) with a computed outOfRange
 * flag; narrative impressions carry text. Both feed snapshot + anomaly detection.
 */
@Entity('document_finding')
@Index(['documentId'])
export class DocumentFinding {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  documentId: string;

  @ManyToOne(() => ClinicalDocument, (document) => document.findings)
  @JoinColumn({ name: 'documentId' })
  document: ClinicalDocument;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column({ type: 'enum', enum: FindingType })
  findingType: FindingType;

  @Column()
  name: string;

  @Column({ type: 'numeric', nullable: true })
  valueNumeric: string | null;

  @Column({ type: 'varchar', nullable: true })
  unit: string | null;

  @Column({ type: 'numeric', nullable: true })
  referenceLow: string | null;

  @Column({ type: 'numeric', nullable: true })
  referenceHigh: string | null;

  /** The range exactly as printed on the report. */
  @Column({ type: 'varchar', nullable: true })
  referenceText: string | null;

  @Column({ type: 'boolean', nullable: true })
  outOfRange: boolean | null;

  /** Clinical significance tag where clearly abnormal. */
  @Column({ type: 'varchar', nullable: true })
  significance: string | null;

  /** Narrative text for impression-type findings. */
  @Column({ type: 'text', nullable: true })
  text: string | null;

  @Column({ type: 'jsonb' })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
