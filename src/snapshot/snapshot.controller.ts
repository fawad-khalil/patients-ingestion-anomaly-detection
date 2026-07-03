import { Controller, Get, Param } from '@nestjs/common';
import { SnapshotDto } from './dto/snapshot.dto';
import { SnapshotService } from './snapshot.service';

@Controller('patients')
export class SnapshotController {
  constructor(private readonly snapshot: SnapshotService) {}

  @Get(':id/snapshot')
  getSnapshot(@Param('id') id: string): Promise<SnapshotDto> {
    return this.snapshot.getSnapshot(id);
  }
}
