import { VillageLocationResponseDto } from '../dto/geography-response.dto';
import { VillageLocation } from '../entities/village-location.entity';

export class VillageLocationMapper {
  static toResponse(entity: VillageLocation): VillageLocationResponseDto {
    return {
      villageId: String(entity.villageId),
      latitude: entity.latitude ?? null,
      longitude: entity.longitude ?? null,
      description: entity.description ?? null,
      elevationM: entity.elevationM ?? null,
      areaKm2: entity.areaKm2 ?? null,
      geocodeProvider: entity.geocodeProvider ?? null,
      geocodedAt: entity.geocodedAt ?? null,
      updatedBy: entity.updatedBy == null ? null : String(entity.updatedBy),
      updatedAt: entity.updatedAt,
      version: Number(entity.version),
    };
  }
}
