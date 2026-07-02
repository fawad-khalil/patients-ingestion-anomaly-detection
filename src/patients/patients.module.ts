import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Patient } from './entities/patient.entity';
import { PatientIdentifier } from './entities/patient-identifier.entity';
import { PatientsService } from './patients.service';

@Module({
  imports: [TypeOrmModule.forFeature([Patient, PatientIdentifier])],
  providers: [PatientsService],
  exports: [PatientsService],
})
export class PatientsModule {}
