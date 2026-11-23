import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { SourceModule } from '../source/source.module';
import { VillageModule } from '../village/village.module';
import { HistoricalEventController } from './controllers/historical-event.controller';
import { HistoricalOverviewController } from './controllers/historical-overview.controller';
import { HistoricalEvent } from './entities/historical-event.entity';
import { HistoricalOverview } from './entities/historical-overview.entity';
import { HistoricalEventService } from './services/historical-event.service';
import { HistoricalOverviewService } from './services/historical-overview.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([HistoricalOverview, HistoricalEvent]),
    AuditModule,
    SourceModule,
    VillageModule,
  ],
  controllers: [HistoricalOverviewController, HistoricalEventController],
  providers: [HistoricalOverviewService, HistoricalEventService],
})
export class HistoryModule {}
