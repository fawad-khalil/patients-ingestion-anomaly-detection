import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';
import { CaptureMethod } from './observation.entity';
import { DocumentFinding } from './document-finding.entity';

/**
 * A qualitative, multi-valued source document (lab report, imaging study). Kept
 * separate from Observation because its findings are narrative + multi-valued.
 */
@Entity('clinical_document')
export class ClinicalDocument {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient)
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column()
  facility: string;

  /** cbc | renal_ultrasound | echocardiogram | chest_xray | ... */
  @Column()
  reportType: string;

  @Column({ type: 'varchar', nullable: true })
  title: string | null;

  /** UTC study/test date. */
  @Column({ type: 'timestamptz' })
  effectiveTime: Date;

  @Column()
  source: string;

  @Column({ type: 'enum', enum: CaptureMethod })
  captureMethod: CaptureMethod;

  /** The facility MRN printed on the document (feeds the identity map). */
  @Column({ type: 'varchar', nullable: true })
  mrn: string | null;

  @Column({ type: 'jsonb' })
  raw: unknown;

  @OneToMany(() => DocumentFinding, (finding) => finding.document)
  findings: DocumentFinding[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
