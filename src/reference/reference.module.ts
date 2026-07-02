import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Allergy } from './entities/allergy.entity';
import { CareTeamMember } from './entities/care-team-member.entity';
import { Condition } from './entities/condition.entity';
import { MedicationSchedule } from './entities/medication-schedule.entity';
import { ReferenceService } from './reference.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Condition,
      MedicationSchedule,
      Allergy,
      CareTeamMember,
    ]),
  ],
  providers: [ReferenceService],
  exports: [ReferenceService],
})
export class ReferenceModule {}
