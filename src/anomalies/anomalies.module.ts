import { Module } from '@nestjs/common';
import { AnomalyService } from './anomaly.service';

/**
 * No repos/controller: AnomalyService takes already-fetched data from
 * SnapshotService (see snapshot.service.ts) and computes anomalies in-memory
 * per request — anomalies only surface via the snapshot endpoint, there is
 * no separate history/list API.
 */
@Module({
  providers: [AnomalyService],
  exports: [AnomalyService],
})
export class AnomaliesModule {}
