import { LandmarkResponseDto } from '../dto/landmark-response.dto';
import { Landmark } from '../entities/landmark.entity';

function safeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Landmark metadata exceeds the safe integer range');
  return value;
}

export class LandmarkMapper {
  static toResponse(row: Landmark): LandmarkResponseDto {
    return {
      id: safeInteger(Number(row.id)),
      villageId: safeInteger(row.villageId),
      name: row.name,
      landmarkType: row.landmarkType,
      description: row.description,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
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
