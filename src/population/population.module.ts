import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { SourceModule } from '../source/source.module';
import { VillageModule } from '../village/village.module';
import { PopulationController } from './controllers/population.controller';
import { PopulationRecord } from './entities/population-record.entity';
import { PopulationService } from './services/population.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PopulationRecord]),
    AuditModule,
    SourceModule,
    VillageModule,
  ],
  controllers: [PopulationController],
  providers: [PopulationService],
})
export class PopulationModule {}
