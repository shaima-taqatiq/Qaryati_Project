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

// sourceId and referenceYear identify the claim and are immutable after
// creation. Sending either is rejected (the global ValidationPipe forbids
// unknown properties). A wrong source or year is fixed by rejecting the
// record and creating a new one.
export class UpdatePopulationDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsOptional()
  // Exact integer only: Number() would turn "", true or "0x10" into a value.
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  // population_record.population_value is a PostgreSQL INTEGER.
  @Max(2147483647)
  populationValue?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'referenceDate must be in YYYY-MM-DD format',
  })
  @IsISO8601({ strict: true })
  referenceDate?: string | null;

  @IsOptional()
  @IsString()
  // Same limit as the other free-text fields (descriptions).
  @MaxLength(5000)
  note?: string | null;
}
