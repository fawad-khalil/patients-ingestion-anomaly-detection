import { ObservationKind } from '../timeline/entities/observation.entity';
import { Severity } from './thresholds';

export type AnomalyCategory =
  'threshold' | 'adherence' | 'trend' | 'document_finding' | 'correlation';

/**
 * Common intermediate shape every detector emits. `kind` is an internal tag
 * (not exposed on the DTO) the correlation pass uses to find e.g. the
 * blood-pressure threshold/trend anomalies without string-sniffing titles.
 */
export interface DetectedAnomaly {
  category: AnomalyCategory;
  kind?: ObservationKind;
  severity: Severity;
  title: string;
  description: string;
  effectiveTime: Date;
  relatedObservationIds: string[];
  evidence: Record<string, unknown>;
  /** Number of distinct corroborating readings/signals — feeds the priority score. */
  corroborationCount: number;
}
