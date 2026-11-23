import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { VillageModule } from '../village/village.module';
import { FacilityController } from './facility.controller';
import { FacilityService } from './facility.service';
import { Facility } from './entities/facility.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Facility]), AuditModule, VillageModule],
  controllers: [FacilityController],
  providers: [FacilityService],
})
export class FacilityModule {}
