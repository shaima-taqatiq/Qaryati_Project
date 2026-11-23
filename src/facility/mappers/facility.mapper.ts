import { InternalServerErrorException } from '@nestjs/common';
import { toSafeInteger } from '../../common/utils/safe-integer';
import { FacilityResponseDto } from '../dto/facility-response.dto';
import { Facility } from '../entities/facility.entity';

function storedInteger(value: unknown, minimum: number): number {
  const parsed = toSafeInteger(value);
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new InternalServerErrorException('facility contains an unrepresentable integer');
  }
  return parsed;
}

export class FacilityMapper {
  static toResponse(row: Facility): FacilityResponseDto {
    return {
      id: storedInteger(row.id, 1),
      villageId: storedInteger(row.villageId, 1),
      facilityType: row.facilityType,
      name: row.name,
      description: row.description,
      createdBy: row.createdBy === null ? null : storedInteger(row.createdBy, 1),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      version: storedInteger(row.version, 0),
    };
  }
}
