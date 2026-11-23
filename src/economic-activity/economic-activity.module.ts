import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { VillageModule } from '../village/village.module';
import { EconomicActivityController } from './economic-activity.controller';
import { EconomicActivityService } from './economic-activity.service';
import { EconomicActivity } from './entities/economic-activity.entity';

@Module({
  imports: [TypeOrmModule.forFeature([EconomicActivity]), AuditModule, VillageModule],
  controllers: [EconomicActivityController],
  providers: [EconomicActivityService],
})
export class EconomicActivityModule {}
