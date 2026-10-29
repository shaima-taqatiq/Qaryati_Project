import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePopulationDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  populationValue: number;

  // The allowed range (1800..current year) is enforced by PopulationPolicy.
  @Type(() => Number)
  @IsInt()
  referenceYear: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'referenceDate must be in YYYY-MM-DD format',
  })
  @IsISO8601({ strict: true })
  referenceDate?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId: number;

  @IsOptional()
  @IsString()
  note?: string;
}
