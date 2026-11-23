import { InternalServerErrorException } from '@nestjs/common';
import { toSafeInteger } from '../../common/utils/safe-integer';
import { EconomicActivityResponseDto } from '../dto/economic-activity-response.dto';
import { EconomicActivity } from '../entities/economic-activity.entity';

function storedInteger(value: unknown, minimum: number): number {
  const parsed = toSafeInteger(value);
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new InternalServerErrorException('Economic activity contains an unrepresentable integer');
  }
  return parsed;
}

export class EconomicActivityMapper {
  static toResponse(row: EconomicActivity): EconomicActivityResponseDto {
    return {
      id: storedInteger(row.id, 1),
      villageId: storedInteger(row.villageId, 1),
      category: row.category,
      name: row.name,
      description: row.description,
      createdBy: row.createdBy === null ? null : storedInteger(row.createdBy, 1),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      version: storedInteger(row.version, 0),
    };
  }
}
