import { migrationsOnStartup } from './database/migration-startup';
import { AddAuditRequestIdIndex1700000000003 } from './database/migrations/1700000000003-AddAuditRequestIdIndex';
import { AccessSession } from './auth/sessions/entities/access-session.entity';
import { CreateAccessSessions1700000000002 } from './database/migrations/1700000000002-CreateAccessSessions';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CulturalElementModule } from './cultural-element/cultural-element.module';
import { FacilityModule } from './facility/facility.module';
import { LandmarkModule } from './landmark/landmark.module';
import { VillageModule } from './village/village.module';
import { SourceModule } from './source/source.module';
import { AuthModule } from './auth/auth.module';
import { VerificationModule } from './verification/verification.module';
import { PopulationModule } from './population/population.module';
import { GeocodingModule } from './geocoding/geocoding.module';
import { EconomicActivityModule } from './economic-activity/economic-activity.module';
import { GeographyModule } from './geography/geography.module';
import { HistoryModule } from './history/history.module';

import { AppController } from './app.controller';
import { AppService } from './app.service';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { CommonLoggingModule } from './common/logging/common-logging.module';

import './common/config/postgres-types';

import { CreateTables1700000000000 } from './database/migrations/1700000000000-CreateTables';
import { SeedGovernorates1700000000001 } from './database/migrations/1700000000001-SeedGovernorates';
import { AddPopulationReviewColumns1700000000002 } from './database/migrations/1700000000002-AddPopulationReviewColumns';
import { AddGeographyIndexesAndVersion1700000000003 } from './database/migrations/1700000000003-AddGeographyIndexesAndVersion';
import { AddHistoryUpdatedBy1700000000004 } from './database/migrations/1700000000004-AddHistoryUpdatedBy';
import { AddHistoricalEventTimelineIndex1700000000005 } from './database/migrations/1700000000005-AddHistoricalEventTimelineIndex';

@Module({
  imports: [
    CommonLoggingModule,
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    TypeOrmModule.forRoot({
      migrationsRun: migrationsOnStartup(process.env.DB_RUN_MIGRATIONS),
      type: 'postgres',
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      username: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE,
      autoLoadEntities: true,
      entities: [AccessSession],
      synchronize: false,
      migrations: [
        CreateTables1700000000000,
        SeedGovernorates1700000000001,
        AddPopulationReviewColumns1700000000002,
        AddGeographyIndexesAndVersion1700000000003,
        AddHistoryUpdatedBy1700000000004,
        AddHistoricalEventTimelineIndex1700000000005,
        CreateAccessSessions1700000000002,
        AddAuditRequestIdIndex1700000000003,
      ],
    }),

    CulturalElementModule,
    FacilityModule,
    LandmarkModule,
    VillageModule,
    SourceModule,
    AuthModule,
    VerificationModule,
    PopulationModule,
    EconomicActivityModule,
    GeographyModule,
    GeocodingModule,
    HistoryModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
