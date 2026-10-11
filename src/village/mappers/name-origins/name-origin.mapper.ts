import { NameOrigin } from '../../entities/name-origins/name-origin.entity';
import { NameOriginResponseDto } from '../../dto/name-origins/name-origin-response.dto';

export class NameOriginMapper {
  static toResponse(entity: NameOrigin): NameOriginResponseDto {
    return {
      id: String(entity.id),
      villageId: String(entity.villageId),
      meaning: entity.meaning,
      explanation: entity.explanation,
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
