import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

// sourceId and referenceYear identify the claim and are immutable after
// creation. Sending either is rejected (the global ValidationPipe forbids
// unknown properties). A wrong source or year is fixed by rejecting the
// record and creating a new one.
export class UpdatePopulationDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  populationValue?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'referenceDate must be in YYYY-MM-DD format',
  })
  @IsISO8601({ strict: true })
  referenceDate?: string | null;

  @IsOptional()
  @IsString()
  note?: string | null;
}
