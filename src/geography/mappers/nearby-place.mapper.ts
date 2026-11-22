import { NearbyPlaceResponseDto } from '../dto/geography-response.dto';
import { NearbyPlace } from '../entities/nearby-place.entity';

export class NearbyPlaceMapper {
  static toResponse(entity: NearbyPlace): NearbyPlaceResponseDto {
    return {
      id: String(entity.id),
      villageId: String(entity.villageId),
      nearbyVillageId:
        entity.nearbyVillageId == null ? null : String(entity.nearbyVillageId),
      name: entity.name,
      placeType: entity.placeType,
      distanceKm: entity.distanceKm ?? null,
      direction: entity.direction ?? null,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      version: Number(entity.version),
    };
  }
}
