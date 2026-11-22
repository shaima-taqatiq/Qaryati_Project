import {
  CompassDirection,
  NearbyPlaceType,
} from '../entities/nearby-place.entity';

export class VillageLocationResponseDto {
  villageId: string;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  elevationM: number | null;
  areaKm2: number | null;
  geocodeProvider: string | null;
  geocodedAt: Date | null;
  updatedBy: string | null;
  updatedAt: Date;
  version: number;
}

export class NearbyPlaceResponseDto {
  id: string;
  villageId: string;
  nearbyVillageId: string | null;
  name: string;
  placeType: NearbyPlaceType;
  distanceKm: number | null;
  direction: CompassDirection | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
