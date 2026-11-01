import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { toSafeInteger } from '../../common/utils/safe-integer';

export class CreatePopulationDto {
  // Exact integer only: Number() would turn "", true or "0x10" into a value.
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  // population_record.population_value is a PostgreSQL INTEGER.
  @Max(2147483647)
  populationValue: number;

  // The allowed range (1800..current year) is enforced by PopulationPolicy.
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  referenceYear: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'referenceDate must be in YYYY-MM-DD format',
  })
  @IsISO8601({ strict: true })
  referenceDate?: string;

  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;

  @IsOptional()
  @IsString()
  // Same limit as the other free-text fields (descriptions).
  @MaxLength(5000)
  note?: string;
}
