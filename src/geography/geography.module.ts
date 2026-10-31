import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { VillageModule } from '../village/village.module';
import { NearbyPlaceController } from './controllers/nearby-place.controller';
import { VillageLocationController } from './controllers/village-location.controller';
import { NearbyPlace } from './entities/nearby-place.entity';
import { VillageLocation } from './entities/village-location.entity';
import { NearbyPlaceService } from './services/nearby-place.service';
import { VillageLocationService } from './services/village-location.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([VillageLocation, NearbyPlace]),
    AuditModule,
    VillageModule,
  ],
  controllers: [VillageLocationController, NearbyPlaceController],
  providers: [VillageLocationService, NearbyPlaceService],
})
export class GeographyModule {}
