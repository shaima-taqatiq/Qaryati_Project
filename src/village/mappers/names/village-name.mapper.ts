import { VillageName } from '../../entities/names/village-name.entity';
import { VillageNameResponseDto } from '../../dto/names/village-name-response.dto';

export class VillageNameMapper {
  static toResponse(entity: VillageName): VillageNameResponseDto {
    return {
      id: String(entity.id),
      villageId: String(entity.villageId),
      name: entity.name,
      language: entity.language,
      nameType: entity.nameType,
      periodFrom: entity.periodFrom,
      periodTo: entity.periodTo,
      sourceId: String(entity.sourceId),
      dataStatus: entity.dataStatus,
      createdBy:
        entity.createdBy === null ? null : String(entity.createdBy),
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      verifiedBy:
        entity.verifiedBy === null ? null : String(entity.verifiedBy),
      verifiedAt: entity.verifiedAt,
      version: Number(entity.version),
    };
  }
}
