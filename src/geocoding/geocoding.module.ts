import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VillageModule } from '../village/village.module';
import { GEOCODING_PROVIDER } from './geocoding-provider';
import { GEOCODING_CONFIG, loadGeocodingConfig } from './geocoding.config';
import { GeocodingController } from './geocoding.controller';
import { GeocodingService } from './geocoding.service';
import { NominatimProvider } from './providers/nominatim.provider';

@Module({
  imports: [VillageModule],
  controllers: [GeocodingController],
  providers: [
    { provide: GEOCODING_CONFIG, useFactory: loadGeocodingConfig, inject: [ConfigService] },
    { provide: GEOCODING_PROVIDER, useClass: NominatimProvider },
    GeocodingService,
  ],
  exports: [GeocodingService],
})
export class GeocodingModule {}
