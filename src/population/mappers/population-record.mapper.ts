import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationResponseDto } from '../dto/population-response.dto';

export class PopulationRecordMapper {
  static toResponse(entity: PopulationRecord): PopulationResponseDto {
    return {
      id: String(entity.id),
      villageId: String(entity.villageId),
      populationValue: entity.populationValue,
      referenceYear: entity.referenceYear,
      referenceDate: entity.referenceDate,
      sourceId: String(entity.sourceId),
      note: entity.note,
      dataStatus: entity.dataStatus,
      createdBy:
        entity.createdBy === null ? null : String(entity.createdBy),
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      verifiedBy:
        entity.verifiedBy === null ? null : String(entity.verifiedBy),
      verifiedAt: entity.verifiedAt,
      updatedBy: entity.updatedBy == null ? null : String(entity.updatedBy),
      reviewedBy: entity.reviewedBy == null ? null : String(entity.reviewedBy),
      reviewedAt: entity.reviewedAt ?? null,
      reviewReason: entity.reviewReason ?? null,
      version: Number(entity.version),
    };
  }
}
