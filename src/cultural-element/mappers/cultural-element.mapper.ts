import { CulturalElementResponseDto } from '../dto/cultural-element-response.dto';
import { CulturalElement } from '../entities/cultural-element.entity';

function safeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('Cultural element metadata exceeds the safe integer range');
  }
  return value;
}

export class CulturalElementMapper {
  static toResponse(row: CulturalElement): CulturalElementResponseDto {
    return {
      id: safeInteger(row.id),
      villageId: safeInteger(row.villageId),
      category: row.category,
      name: row.name,
      description: row.description,
      sourceId: safeInteger(row.sourceId),
      dataStatus: row.dataStatus,
      createdBy: row.createdBy === null ? null : safeInteger(row.createdBy),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      verifiedBy: row.verifiedBy === null ? null : safeInteger(row.verifiedBy),
      verifiedAt: row.verifiedAt,
      version: safeInteger(row.version),
    };
  }
}
